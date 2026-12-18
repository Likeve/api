import AppKit
import Security
import CryptoKit

enum Launcher {
    static func profile(_ base:String,_ uid:Int) -> String {
        SHA256.hash(data:Data("\(base)#\(uid)".utf8)).prefix(12).map { String(format:"%02x",$0) }.joined()
    }
    static func query(_ id:String)->Obj {
        [kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:"app.relaykit.mac",kSecAttrAccount as String:id]
    }
    static func clear(_ id:String) { SecItemDelete(query(id) as CFDictionary) }
    static func save(_ key:String,_ id:String) throws {
        clear(id)
        var q = query(id)
        q[kSecValueData as String] = Data(key.utf8)
        q[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        guard SecItemAdd(q as CFDictionary,nil) == errSecSuccess else { throw Issue("无法写入钥匙串，请检查系统授权。") }
    }
    static func authenticate(_ id:String) -> Never {
        var q = query(id)
        q[kSecReturnData as String] = true
        var item:CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary,&item)==errSecSuccess, let d=item as? Data else { exit(1) }
        FileHandle.standardOutput.write(d)
        exit(0)
    }
    static let bundleID = "com.openai.codex"
    static var running:Bool { !NSRunningApplication.runningApplications(withBundleIdentifier:bundleID).isEmpty }
    static var desktop:URL? { NSWorkspace.shared.urlForApplication(withBundleIdentifier:bundleID) }
    static func folder(_ id:String) throws -> URL {
        let root = try FileManager.default.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:true)
        let dir = root.appendingPathComponent("RelayKit/Profiles/"+id,isDirectory:true)
        try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
        return dir
    }
    static func quoted(_ x:String) -> String { "'"+x.replacingOccurrences(of:"'",with:"'\\''")+"'" }
    static var cliPath:String? {
        let paths:[String?] = [desktop?.appendingPathComponent("Contents/Resources/codex-cli/bin/codex").path,
                     "/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex",
                     "/Applications/Codex.app/Contents/Resources/codex-cli/bin/codex",
                     "/opt/homebrew/bin/codex","/usr/local/bin/codex",
                     FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".npm-global/bin/codex").path]
        return paths.compactMap({$0}).first(where:{FileManager.default.isExecutableFile(atPath:$0)})
    }
    // Keep the installed version's tool and reasoning capabilities for the real model.
    static func templates() throws -> [Obj]? {
        guard let cli=cliPath else {return nil}
        let tmp=FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at:tmp,withIntermediateDirectories:true)
        defer {try? FileManager.default.removeItem(at:tmp)}
        let task=Process(), pipe=Pipe()
        task.executableURL=URL(fileURLWithPath:cli)
        task.arguments=["debug","models","--bundled"]
        task.environment=["CODEX_HOME":tmp.path,"PATH":"/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"]
        task.currentDirectoryURL=tmp
        task.standardOutput=pipe
        task.standardError=FileHandle.nullDevice
        try task.run()
        let data=pipe.fileHandleForReading.readDataToEndOfFile()
        task.waitUntilExit()
        guard task.terminationStatus==0,let bundle=try JSONSerialization.jsonObject(with:data) as? Obj else {return nil}
        return bundle.rows("models")
    }
    static func prepare(_ base:String, _ id:String, models:[Obj], accountName:String, in dir:URL) throws {
        guard let model=models.first?.s("model"), !model.isEmpty else {throw Issue("暂时没有可用模型。")}
        let templates = (try? Launcher.templates()) ?? []
        let entries = models.enumerated().map { index,item -> Obj in
            var entry:Obj = templates.first(where:{$0.s("slug")==item.s("capabilityModel")}) ?? [
                "base_instructions":"You are Codex, a coding assistant.","shell_type":"unified_exec",
                "truncation_policy":["mode":"tokens","limit":10000],"support_verbosity":false,
                "supported_reasoning_levels":[],"experimental_supported_tools":[]
            ]
            entry["slug"]=item.s("model")
            entry["display_name"]=item.s("displayName")+" · "+item.s("level")
            entry["description"]=index==0 ? "ChentoAI · 默认模型":"ChentoAI"
            entry["visibility"]="list"
            entry["supported_in_api"]=true
            entry["priority"]=index+1
            entry["upgrade"]=nil
            entry["availability_nux"]=nil
            entry["service_tiers"]=[]
            entry["additional_speed_tiers"]=[]
            entry["use_responses_lite"]=false
            return entry
        }
        let catalog=dir.appendingPathComponent("relaykit-models.json")
        try JSONSerialization.data(withJSONObject:["models":entries]).write(to:catalog,options:.atomic)
        func literal(_ text:String) throws -> String { String(decoding:try JSONEncoder().encode(text),as:UTF8.self).replacingOccurrences(of:"\\/",with:"/") }
        guard let path = Bundle.main.executableURL?.path else { throw Issue("请先将应用拖入应用程序。") }
        let defaults = """
        model_provider = "relaykit"
        model = \(try literal(model))
        model_catalog_json = \(try literal(catalog.path))
        """
        let provider = """
        [model_providers.relaykit]
        name = \(try literal(accountName.isEmpty ? "ChentoAI" : accountName))
        base_url = \(try literal(base+"/v1"))
        wire_api = "responses"
        requires_openai_auth = false
        [model_providers.relaykit.auth]
        command = \(try literal(path))
        args = ["--provider-auth", "\(id)"]
        """
        let file=dir.appendingPathComponent("config.toml")
        var extra=[String](),section=""
        let icon = #"dock-icon-preference = "codex-system""#
        var hasDesktop=false
        if FileManager.default.fileExists(atPath:file.path) {
            for line in try String(contentsOf:file,encoding:.utf8).components(separatedBy:.newlines) {
                let t=line.trimmingCharacters(in:.whitespaces)
                if t.hasPrefix("[") {section=String(t.prefix(while:{$0 != "#"})).trimmingCharacters(in:.whitespaces)}
                if section=="[desktop]" {
                    if !hasDesktop {
                        extra.append(line)
                        extra.append(icon)
                        hasDesktop=true
                        continue
                    }
                    if t.range(of:#"^["']?dock-icon-preference["']?\s*="#,options:.regularExpression) != nil {continue}
                }
                if ["[model_providers.relaykit]","[model_providers.relaykit.auth]"].contains(section){continue}
                if section.isEmpty && t.range(of:"^(model_provider|model|model_catalog_json)\\s*=",options:.regularExpression) != nil {continue}
                extra.append(line)
            }
        }
        if !hasDesktop {extra.append(contentsOf:["[desktop]",icon])}
        let old=extra.joined(separator:"\n").trimmingCharacters(in:.whitespacesAndNewlines)
        let merged=defaults+"\n"+old+"\n"+provider+"\n"
        try merged.write(to:file,atomically:true,encoding:.utf8)
    }

    @MainActor static func launch(_ dir:URL?,project:URL? = nil) async throws {
        if let project, let dir {
            guard let cli = cliPath else {
                throw Issue("没有找到 Codex，请先安装桌面版或 CLI。")
            }
            let script = dir.appendingPathComponent("Open.command")
            let text = """
            #!/bin/zsh
            set -eu
            cd \(quoted(project.path))
            export CODEX_HOME=\(quoted(dir.path))
            exec \(quoted(cli))
            """
            try text.write(to:script,atomically:true,encoding:.utf8)
            try FileManager.default.setAttributes([.posixPermissions:0o700],ofItemAtPath:script.path)
            guard NSWorkspace.shared.open(script) else { throw Issue("无法打开终端。") }
            return
        }
        guard !running else { throw Issue("请先保存工作并用 ⌘Q 退出 Codex，再切换。也可直接选择终端模式。") }
        guard let app = desktop else { throw Issue("未找到 Codex 桌面版，请先安装。") }
        let cfg = NSWorkspace.OpenConfiguration()
        if let dir { cfg.environment = ["CODEX_HOME":dir.path] }
        _ = try await NSWorkspace.shared.openApplication(at:app,configuration:cfg)
    }
}

