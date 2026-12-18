import Foundation

typealias Obj = [String:Any]
struct Issue: LocalizedError {
    let text:String
    init(_ text:String) { self.text = text }
    var errorDescription:String? { text }
}
extension Dictionary where Key == String, Value == Any {
    func s(_ k:String)->String { self[k] as? String ?? "" }
    func n(_ k:String)->Int { (self[k] as? NSNumber)?.intValue ?? Int(s(k)) ?? 0 }
    func d(_ k:String)->Double { (self[k] as? NSNumber)?.doubleValue ?? Double(s(k)) ?? 0 }
    func yes(_ k:String)->Bool { self[k] as? Bool == true }
    func rows(_ k:String)->[Obj] { self[k] as? [Obj] ?? [] }
    func obj(_ k:String)->Obj { self[k] as? Obj ?? [:] }
}
final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session:URLSession,task:URLSessionTask,willPerformHTTPRedirection response:HTTPURLResponse,newRequest request:URLRequest,completionHandler:@escaping(URLRequest?)->Void) { completionHandler(nil) }
}

@MainActor final class Gateway {
    let base:String
    var access = ""
    var http = URLSession(configuration:.ephemeral,delegate:NoRedirect(),delegateQueue:nil)
    init(_ endpoint:String) {
        let u = URL(string:endpoint)!
        precondition((u.scheme == "https" || (u.scheme == "http" && u.host == "127.0.0.1")) && u.user == nil && u.password == nil && u.query == nil && u.fragment == nil && u.path.isEmpty)
        base = endpoint
    }
    func send(_ path:String,_ body:Obj=[:]) async throws -> Obj {
        var req = URLRequest(url:URL(string:base+path)!,timeoutInterval:15)
        req.httpMethod="POST"
        req.setValue("application/json",forHTTPHeaderField:"Content-Type")
        if !access.isEmpty { req.setValue("Bearer "+access,forHTTPHeaderField:"Authorization") }
        req.httpBody=try JSONSerialization.data(withJSONObject:body)
        let (data,response)=try await http.data(for:req)
        guard let d=try JSONSerialization.jsonObject(with:data) as? Obj else {throw Issue("服务响应格式异常")}
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {throw Issue(d.obj("error").s("message"))}
        return d
    }
    func probe(_ model:String,key:String) async throws {
        var req = URLRequest(url:URL(string:base+"/v1/responses")!,timeoutInterval:60)
        req.httpMethod = "POST"
        req.setValue("application/json",forHTTPHeaderField:"Content-Type")
        req.setValue("Bearer "+key,forHTTPHeaderField:"Authorization")
        req.httpBody = try JSONSerialization.data(withJSONObject:["model":model,"input":[["role":"user","content":"Reply only OK."]],"instructions":"Answer briefly.","store":false,"stream":true] as Obj)
        let (bytes,response) = try await http.bytes(for:req)
        guard let r = response as? HTTPURLResponse, r.statusCode == 200 else {
            var data=Data()
            for try await byte in bytes { if data.count>4096 { break };data.append(byte) }
            if let d = try? JSONSerialization.jsonObject(with:data) as? Obj {throw Issue(d.obj("error").s("message"))}
            throw Issue("线路测试失败（HTTP \((response as? HTTPURLResponse)?.statusCode ?? 0)），请检查模型、余额和 Responses 支持。")
        }
        for try await line in bytes.lines where line.hasPrefix("data:") {
            if let d = try? JSONSerialization.jsonObject(with:Data(line.dropFirst(5).utf8)) as? Obj, d.s("type") == "response.completed" { return }
        }
        throw Issue("未收到完整的 Responses 流，请更换模型。")
    }
}
