import SwiftUI


private let ink = Color.black
private let accent = Color.black
private let accentPressed = Color(white:0.10)
private let actionBlue = Color(red:66.0/255,green:66.0/255,blue:245.0/255)
private let actionBluePressed = Color(red:50.0/255,green:50.0/255,blue:210.0/255)
private let selectionBlue = Color(red:66.0/255,green:66.0/255,blue:245.0/255)
private let mute = Color(white:0.43)
private let hairline = Color(white:0.89)
private let sidebarBg = Color.black
private let sidebarMute = Color(white:0.68)
private let paper = Color.white
private let fieldBg = Color(white:0.97)
private let selectionBg = Color(white:0.92)
private let danger = Color.black
private let success = Color.black
private let successBg = Color(white:0.94)

@main struct Entry {
    @MainActor static func main() {
        let args = CommandLine.arguments
        if args.count == 3 && args[1] == "--provider-auth" { Launcher.authenticate(args[2]) }
        ChentoAIApp.main()
    }
}
struct ChentoAIApp:App {
    @StateObject private var session=Session()
    var body:some Scene {
        Window("ChentoAI",id:"relay") {
            Main().environmentObject(session).tint(accent).frame(width:1060,height:740).preferredColorScheme(.light)
        }.windowResizability(.contentSize).windowStyle(.hiddenTitleBar)
        MenuBarExtra {
            MenuPanel().environmentObject(session).tint(accent).preferredColorScheme(.light)
        } label: {
            MenuBarLabel().environmentObject(session)
        }.menuBarExtraStyle(.window)
    }
}
struct Primary:ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    var blue=false
    func makeBody(configuration:Configuration)->some View {
        configuration.label.font(.system(size:13,weight:.semibold))
            .padding(.horizontal,20).frame(height:42).foregroundStyle(.white)
            .background(
                blue ? (configuration.isPressed ? actionBluePressed:actionBlue)
                     : (configuration.isPressed ? accentPressed:accent),
                in:RoundedRectangle(cornerRadius:13)
            )
            .scaleEffect(configuration.isPressed ? 0.96:1)
            .animation(.easeOut(duration:0.15),value:configuration.isPressed)
            .opacity(enabled ? 1:0.4)
    }
}
struct Secondary:ButtonStyle {
    func makeBody(configuration:Configuration)->some View {
        configuration.label.font(.system(size:12,weight:.semibold))
            .padding(.horizontal,15).frame(height:40).foregroundStyle(ink)
            .background(configuration.isPressed ? selectionBg:paper,in:RoundedRectangle(cornerRadius:12))
            .overlay(RoundedRectangle(cornerRadius:12).strokeBorder(hairline,lineWidth:1))
            .scaleEffect(configuration.isPressed ? 0.96:1)
            .animation(.easeOut(duration:0.15),value:configuration.isPressed)
    }
}
struct Quiet:ButtonStyle {
    var tint:Color=mute
    func makeBody(configuration:Configuration)->some View {
        configuration.label
            .font(.system(size:12,weight:.medium))
            .foregroundStyle(configuration.isPressed ? ink:tint)
    }
}
extension View {
    func card(matchRowHeight:Bool=false) -> some View {
        self.padding(20).frame(maxWidth:.infinity,maxHeight:matchRowHeight ? .infinity:nil,alignment:.topLeading)
            .background(paper,in:RoundedRectangle(cornerRadius:18))
            .overlay(RoundedRectangle(cornerRadius:18).strokeBorder(hairline,lineWidth:1))
    }
    func field() -> some View {
        self.textFieldStyle(.plain).font(.system(size:13)).padding(.horizontal,11).frame(height:36)
            .background(fieldBg,in:RoundedRectangle(cornerRadius:8))
            .overlay(RoundedRectangle(cornerRadius:8).strokeBorder(hairline,lineWidth:1))
    }
    func monoLabel() -> some View {
        self.font(.system(size:10,weight:.semibold,design:.monospaced)).tracking(0.8).foregroundStyle(mute)
    }
}
@MainActor final class Session:ObservableObject {
    let api=Gateway(Bundle.main.object(forInfoDictionaryKey:"RelayEndpoint") as! String)
    @Published var busy=false; @Published var signed=false; @Published var signup=false
    @Published var name=""; @Published var password=""; @Published var confirm=""; @Published var code=""; @Published var notice=""
    @Published var me=Obj()
    @Published var page=0
    @Published var failed=false; @Published var testing=false
    @Published var paying=false; @Published var payPlan=""; @Published var payURL=""
    @Published var customPoints=""
    private var payID=""
    private var payPoll:Task<Void,Never>?
    private var poll:Task<Void,Never>?
    var profile:String { Launcher.profile(api.base,me.n("id")) }
    var accountName:String { me.s("name") }
    var model:String { me.n("total")>0 ? me.s("model"):"" }
    var title:String { me.s("displayName").isEmpty ? model:me.s("displayName") }
    var usable:Bool { me.n("credit")>0 && !model.isEmpty }
    var models:[Obj] { me.n("total")>0 ? me.rows("models"):[] }
    var ratio:Double { min(1,Double(me.n("credit"))/Double(max(1,me.n("total")))) }
    var expiry:String {
        if me.n("ends")==0 {return me.n("total")>0 ? "长期有效":"兑换积分后即可开始使用"}
        let date=Date(timeIntervalSince1970:Double(me.n("ends")))
        let days=max(0,Int(ceil(date.timeIntervalSinceNow/86400)))
        return (days==0 ? "已到期  ·  ":"剩余 \(days) 天  ·  ")+date.formatted(date:.abbreviated,time:.shortened)+" 到期"
    }
    func amount(_ value:Int)->String {
        (Double(value)/10000).formatted(.number.precision(.fractionLength(0...4)))
    }
    func checked(_ result:Obj) throws -> Obj {
        guard result["models"] != nil else {throw Issue("请先重启并升级 ChentoAI 服务到 0.3。")}
        return result
    }
    func task(_ block:@escaping ()async throws->Void) {
        guard !busy else{return}
        busy=true;notice="";failed=false
        Task { @MainActor in
            defer {busy=false}
            do { try await block() }
            catch let e as URLError {failed=true;notice=e.code == .cannotConnectToHost ? "连接不到本机服务，请先启动 ChentoAI 服务。" : e.localizedDescription}
            catch { failed=true; notice=error.localizedDescription }
        }
    }
    func refresh() async throws {
        if paying && !payID.isEmpty {
            let result=try await api.send("/billing/status",["id":payID])
            if result.yes("paid") { applyPaid(result); return }
        }
        me=try checked(await api.send("/me"))
    }
    private func startPolling() {
        poll?.cancel()
        guard signed else {return}
        poll=Task { @MainActor in
            while !Task.isCancelled {
                do {try await Task.sleep(for:.seconds(30))} catch {return}
                if signed && !busy {try? await refresh()}
            }
        }
    }
    private func stopPolling() { poll?.cancel(); poll=nil }
    func signIn() async throws {
        guard !name.isEmpty,!password.isEmpty else {throw Issue("请输入账号和密码。")}
        if signup && password != confirm { throw Issue("两次输入的密码不一致。") }
        var data=try await api.send(signup ? "/register":"/login",["name":name,"password":password])
        _=try checked(data);api.access=data.s("token");data.removeValue(forKey:"token")
        password="";confirm="";me=data;signed=true;signup=false;page=0
        startPolling()
    }
    func signOut() async {
        let result=try? await api.send("/logout")
        stopPolling()
        endPayment()
        Launcher.clear(profile)
        api.access="";me=[:];signed=false;name="";code=""
        notice = result == nil ? "本机已退出，服务端凭证撤销未确认，最长 24 小时过期。" : "已退出登录"
    }
    func confirmLogout() {
        let alert=NSAlert()
        alert.messageText="退出 ChentoAI？"
        alert.informativeText="该账号的模型授权会失效。请先保存工作。"
        alert.addButton(withTitle:"退出")
        alert.addButton(withTitle:"取消")
        if alert.runModal() == .alertFirstButtonReturn {
            Task { @MainActor in await signOut() }
        }
    }
    func redeem() {
        let value=code.trimmingCharacters(in:.whitespacesAndNewlines)
        guard !value.isEmpty else{return}
        task {
            let result=try await self.api.send("/redeem",["code":value])
            self.me=result;self.code="";self.notice=result.s("message");self.page=0
        }
    }
    func recharge(_ plan:Obj) {
        guard !busy,!paying else{return}
        let id=plan.s("id")
        guard !id.isEmpty else{return}
        busy=true;notice="";failed=false
        Task { @MainActor in
            defer {busy=false}
            do {
                let data=try await self.api.send("/billing/checkout",["plan":id])
                let url=data.s("url"),session=data.s("id")
                guard URL(string:url) != nil,!session.isEmpty else{throw Issue("未能创建支付会话，请稍后重试。")}
                self.payPlan=id;self.payURL=url;self.payID=session;self.paying=true
                self.openCheckout()
                self.notice="已打开 Stripe 结算页面，支付完成后积分会自动到账。"
                self.watchPayment(session)
            }
            catch let e as URLError {self.failed=true;self.notice=e.code == .cannotConnectToHost ? "连接不到本机服务，请先启动 ChentoAI 服务。" : e.localizedDescription}
            catch {self.failed=true;self.notice=error.localizedDescription}
        }
    }
    func rechargeCustom() {
        guard !busy,!paying else{return}
        let spec=me.obj("custom")
        let low=max(1,spec.n("min")),high=spec.n("max")
        let text=customPoints.trimmingCharacters(in:.whitespacesAndNewlines)
        guard let points=Int(text),points>=low,points>0,points<=high else {
            failed=true;notice="自定义积分须为 \(low.formatted())–\(high.formatted()) 的整数。";return
        }
        busy=true;notice="";failed=false
        Task { @MainActor in
            defer {busy=false}
            do {
                let data=try await self.api.send("/billing/checkout",["points":points])
                let url=data.s("url"),session=data.s("id")
                guard URL(string:url) != nil,!session.isEmpty else{throw Issue("未能创建支付会话，请稍后重试。")}
                self.payPlan="custom";self.payURL=url;self.payID=session;self.paying=true
                self.openCheckout()
                self.notice="已打开 Stripe 结算页面，支付完成后积分会自动到账。"
                self.watchPayment(session)
            }
            catch let e as URLError {self.failed=true;self.notice=e.code == .cannotConnectToHost ? "连接不到本机服务，请先启动 ChentoAI 服务。" : e.localizedDescription}
            catch {self.failed=true;self.notice=error.localizedDescription}
        }
    }
    private func openCheckout() {
        guard let url=URL(string:payURL) else{return}
        if !NSWorkspace.shared.open(url) {failed=true;notice="无法打开浏览器，请稍后重试。"}
    }
    func reopenPayment() { openCheckout() }
    private func endPayment() {
        payPoll?.cancel();payPoll=nil
        paying=false;payPlan="";payURL="";payID=""
    }
    func cancelPayment() {
        guard paying else{return}
        endPayment()
        notice="已取消等待支付。如已完成付款，请点击「刷新」核对额度。";failed=false
    }
    private func applyPaid(_ result:Obj) {
        var next=result;next.removeValue(forKey:"paid");me=next
        let msg=result.s("message")
        notice=msg.isEmpty ? "支付成功，积分已到账。":msg
        failed=false
        endPayment()
    }
    private func watchPayment(_ id:String) {
        payPoll?.cancel()
        payPoll=Task { @MainActor in
            var misses=0,waited=0
            while !Task.isCancelled {
                do {try await Task.sleep(for:.seconds(4))} catch {return}
                guard self.paying,self.payID==id,self.signed else{return}
                if self.busy {continue}
                waited+=4
                if waited>900 {self.failed=true;self.notice="等待支付结果超时。如已完成付款，请点击「刷新」核对额度。";self.endPayment();return}
                do {
                    let result=try await self.api.send("/billing/status",["id":id])
                    misses=0
                    if result.yes("paid") {self.applyPaid(result);return}
                } catch {
                    misses+=1
                    if misses>=3 {self.failed=true;self.notice=error.localizedDescription;self.endPayment();return}
                }
            }
        }
    }
    func start(test:Bool=false,project:URL?=nil) async throws {
        let selection=model
        try await refresh()
        guard usable, selection==model else { throw Issue("额度或可用模型已变化，请刷新后重试。") }
        if !test && project==nil && Launcher.running { throw Issue("请先保存工作并用 ⌘Q 退出 Codex，或使用终端模式。") }
        let key=try await api.send(test ? "/probe":"/launch",["model":model]).s("token")
        guard !key.isEmpty else {throw Issue("未获得启动授权。")}
        if test {
            try await api.probe(model,key:key)
            try await refresh()
            notice="线路测试通过，已收到模型回复。"
            return
        }
        let dir=try Launcher.folder(profile)
        try Launcher.prepare(api.base,profile,models:models,accountName:accountName,in:dir)
        try Launcher.save(key,profile)
        try await Launcher.launch(dir,project:project)
        notice="启动请求已发送。请新建对话并在使用记录核对记录。"
    }
    func terminal(){
        let panel=NSOpenPanel()
        panel.canChooseDirectories=true;panel.canChooseFiles=false
        panel.prompt="在此启动 Codex"
        if panel.runModal() == .OK,let url=panel.url {task{try await self.start(project:url)}}
    }
    func launchOriginal(){
        task{try await Launcher.launch(nil)}
    }
}
enum BrandAsset {
    static let image: NSImage = {
        guard let url=Bundle.main.url(forResource:"BrandMark",withExtension:"png"),
              let image=NSImage(contentsOf:url) else { preconditionFailure("Missing BrandMark.png") }
        return image
    }()
}
struct Mark:View {
    var size:CGFloat=28
    var body:some View {
        Image(nsImage:BrandAsset.image).resizable().interpolation(.high)
            .frame(width:size,height:size)
            .clipShape(RoundedRectangle(cornerRadius:size*0.24))
            .overlay(RoundedRectangle(cornerRadius:size*0.24).stroke(.white.opacity(0.18),lineWidth:1))
            .shadow(color:.black.opacity(0.14),radius:size*0.15,y:3)
            .accessibilityLabel("ChentoAI")
    }
}
struct FeatureIcon:View {
    let symbol:String
    var tint:Color=accent
    var body:some View {
        Image(systemName:symbol).font(.system(size:18,weight:.semibold))
            .foregroundStyle(Color(white:43.0/255)).frame(width:40,height:40)
            .background(Color(white:245.0/255),in:RoundedRectangle(cornerRadius:12))
    }
}
struct HoverLift:ViewModifier {
    @State private var hovering=false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    func body(content:Content)->some View {
        content.scaleEffect(hovering && !reduceMotion ? 1.015:1)
            .shadow(color:accent.opacity(hovering ? 0.10:0),radius:14,y:6)
            .animation(.easeOut(duration:0.2),value:hovering)
            .onHover{hovering=$0}
    }
}
private enum FeaturedModel:String,CaseIterable {
    case openai, claude, deepseek, kimi, gemini

    var name:String {
        switch self {
        case .openai: "GPT-6.3 Astra"
        case .claude: "Claude Opus 5.5"
        case .deepseek: "DeepSeek V4 Pro"
        case .kimi: "Kimi K3.1 Pro"
        case .gemini: "Gemini 4 Carbon"
        }
    }

    private static let marks = Dictionary(uniqueKeysWithValues:allCases.compactMap { model -> (FeaturedModel,NSImage)? in
        guard let file=Bundle.main.url(forResource:model.rawValue,withExtension:"png",subdirectory:"ModelMarks"),
              let image=NSImage(contentsOf:file) else { return nil }
        return (model,image)
    })
    var mark:NSImage? { Self.marks[self] }
}
private struct ModelCarousel:View {
    let diameter:CGFloat
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var index=0
    private let models=FeaturedModel.allCases
    private var model:FeaturedModel { models[index] }
    private var slide:AnyTransition {
        guard !reduceMotion else { return .identity }
        // Equal horizontal and vertical offsets give the carousel a 45° path.
        return .asymmetric(
            insertion:.offset(x:52,y:-52).combined(with:.opacity),
            removal:.offset(x:-52,y:52).combined(with:.opacity)
        )
    }

    var body:some View {
        ZStack {
            VStack(spacing:9) {
                Group {
                    if let mark=model.mark {
                        Image(nsImage:mark).renderingMode(.original).resizable().scaledToFit()
                    } else {
                        Image(systemName:"sparkles").font(.system(size:27)).foregroundStyle(ink)
                    }
                }.frame(width:52,height:52)
                Text(model.name).font(.system(size:11,weight:.semibold)).foregroundStyle(ink)
                    .lineLimit(1).minimumScaleFactor(0.8)
            }
            .frame(width:132)
            .id(model)
            .transition(slide)
        }
        .frame(width:diameter,height:diameter)
        .mask {
            Circle().fill(
                RadialGradient(colors:[.white,.clear],center:.center,
                               startRadius:diameter*0.38,endRadius:diameter/2)
            )
        }
        .accessibilityElement(children:.ignore)
        .accessibilityLabel(model.name)
        .task(id:reduceMotion) {
            guard !reduceMotion else { return }
            while !Task.isCancelled {
                do { try await Task.sleep(for:.seconds(2.8)) } catch { return }
                guard !Task.isCancelled else { return }
                withAnimation(.easeInOut(duration:0.60)) {
                    index=(index+1) % models.count
                }
            }
        }
    }
}
struct EnergyOrb:View {
    var ratio:Double=1
    private let coreDiameter:CGFloat=168
    @State private var floating=false
    @State private var spinningCW=false
    @State private var spinningCCW=false
    @State private var parallax=CGPoint.zero
    @State private var hovering=false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var body:some View {
        let p = reduceMotion ? CGPoint.zero : parallax
        ZStack {
            Circle().stroke(Color(white:0.48).opacity(0.25),style:StrokeStyle(lineWidth:1,dash:[5,5]))
                .frame(width:232,height:232)
                .rotationEffect(.degrees(spinningCW ? 360:0))
                .offset(x:-p.x*2,y:-p.y*2)
            Circle().stroke(Color(white:0.48).opacity(0.22),style:StrokeStyle(lineWidth:1,dash:[5,5]))
                .frame(width:202,height:202)
                .rotationEffect(.degrees(spinningCCW ? -360:0))
                .offset(x:-p.x*3,y:-p.y*3)
            ZStack {
                Circle().fill(LinearGradient(colors:[Color.white,Color(white:0.92),Color(white:0.78)],startPoint:.topLeading,endPoint:.bottomTrailing))
                    .frame(width:coreDiameter,height:coreDiameter).shadow(color:Color.black.opacity(0.12),radius:20,y:14)
                Circle().stroke(.white.opacity(0.6),lineWidth:2).frame(width:166,height:166)
                TimelineView(.animation(minimumInterval:1/60,paused:reduceMotion)) { timeline in
                    let time=timeline.date.timeIntervalSinceReferenceDate
                    let stops=(0...32).map { i -> Color in
                        let (h,s,b)=Self.aiColor(Double(i)/32+time*0.175)
                        return Color(hue:h,saturation:s,brightness:b)
                    }
                    Circle().trim(from:0,to:max(0,min(1,ratio)))
                        .stroke(AngularGradient(colors:stops,center:.center),style:StrokeStyle(lineWidth:7,lineCap:.round))
                        .frame(width:184,height:184).rotationEffect(.degrees(-90))
                        .animation(reduceMotion ? nil:.spring(response:0.8,dampingFraction:0.8),value:ratio)
                }
                ModelCarousel(diameter:coreDiameter)
                Image(systemName:"sparkle").font(.system(size:23)).foregroundStyle(Color.black).offset(x:91,y:-67)
                Circle().fill(.white).frame(width:10,height:10).shadow(color:accent.opacity(0.2),radius:5).offset(x:-98,y:48)
            }
            .offset(x:p.x*5,y:p.y*5)
        }
        .frame(width:250,height:250)
        .rotation3DEffect(.degrees(Double(p.x)*11),axis:(x:0,y:1,z:0),perspective:0.7)
        .rotation3DEffect(.degrees(Double(-p.y)*11),axis:(x:1,y:0,z:0),perspective:0.7)
        .scaleEffect(hovering && !reduceMotion ? 0.97:1)
        .animation(.easeOut(duration:0.16),value:p)
        .animation(.spring(response:0.35,dampingFraction:0.75),value:hovering)
        .onContinuousHover { phase in
            guard !reduceMotion else { return }
            switch phase {
            case .active(let location):
                hovering=true
                parallax=CGPoint(x:max(-1,min(1,location.x/125-1)),
                                 y:max(-1,min(1,location.y/125-1)))
            case .ended:
                hovering=false
                parallax = .zero
            }
        }
        .offset(y:floating && !reduceMotion ? -5:3)
        .onAppear{
            guard !reduceMotion else { return }
            withAnimation(.easeInOut(duration:3).repeatForever(autoreverses:true)){floating=true}
            withAnimation(.linear(duration:16).repeatForever(autoreverses:false)){spinningCW=true}
            withAnimation(.linear(duration:12).repeatForever(autoreverses:false)){spinningCCW=true}
        }
    }
    private static func aiColor(_ f:Double)->(Double,Double,Double) {
        // hsla(221,99%,61%) 蓝 · hsla(275,87%,56%) 紫 · hsla(27,100%,62%) 橙 · hsla(0,100%,62%) 红
        let anchors:[(Double,Double,Double)]=[
            (221.0/360, 0.7752, 0.9961),
            (275.0/360, 0.8120, 0.9428),
            (27.0/360, 0.7600, 1.0000),
            (0.0, 0.7600, 1.0000)
        ]
        let x=(f-floor(f))*4
        let i=Int(x)%4, t=x-floor(x), e=t*t*(3-2*t)
        let a=anchors[i], c=anchors[(i+1)%4]
        var dh=c.0-a.0
        if dh>0.5 {dh-=1} else if dh < -0.5 {dh+=1}
        let h=a.0+dh*e
        return (h-floor(h), a.1+(c.1-a.1)*e, a.2+(c.2-a.2)*e)
    }
}
struct UsageBar:View {
    let ratio:Double
    var height:CGFloat=4
    var body:some View {
        GeometryReader{ g in
            ZStack(alignment:.leading) {
                Capsule().fill(selectionBg)
                Capsule().fill(LinearGradient(colors:[Color.black,Color(white:0.24)],startPoint:.leading,endPoint:.trailing)).frame(width:g.size.width*CGFloat(max(0,min(1,ratio))))
            }
        }.frame(height:height)
    }
}
struct Main:View {
    @EnvironmentObject var s:Session
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Namespace private var selection
    let nav=["工作台","兑换积分","使用记录"]
    let icons=["house","gift","chart.xyaxis.line"]
    var sidebar:some View {
        VStack(alignment:.leading,spacing:9) {
            HStack(spacing:10) {
                Mark(size:36)
                VStack(alignment:.leading,spacing:3) {
                    Text("ChentoAI").font(.system(size:19,weight:.bold))
                    Text("YOUR AI, CONNECTED").font(.system(size:8,weight:.medium)).tracking(1.3).foregroundStyle(sidebarMute)
                }
            }.padding(.bottom,36).padding(.leading,8)
            Text("工作空间").font(.system(size:10,weight:.semibold)).foregroundStyle(sidebarMute).padding(.leading,14).padding(.bottom,5)
            ForEach(0..<nav.count,id:\.self){ i in
                Button { s.page=i;s.task{try await s.refresh()} }label:{
                    HStack(spacing:12){
                        Image(systemName:icons[i]).font(.system(size:15,weight:.regular)).symbolVariant(.none).frame(width:30,height:32)
                        Text(nav[i]).font(.system(size:13,weight:.semibold))
                        Spacer()
                        if s.page==i {Circle().fill(selectionBlue).frame(width:5,height:5)}
                    }.padding(.horizontal,12).frame(height:52)
                        .background {
                            if s.page==i {RoundedRectangle(cornerRadius:14).fill(.white.opacity(0.14)).matchedGeometryEffect(id:"nav",in:selection)}
                        }.contentShape(Rectangle())
                        .foregroundStyle(.white.opacity(s.page==i ? 1:0.72))
                }.buttonStyle(.plain).modifier(HoverLift())
            }
            Spacer()
            VStack(alignment:.leading,spacing:9) {
                Text("专注创造，其余交给 AI").font(.system(size:12,weight:.medium))
                Text("独立配置 · 自由切换模型").font(.system(size:10)).foregroundStyle(sidebarMute)
            }.padding(16).frame(maxWidth:.infinity,alignment:.leading).background(.white.opacity(0.07),in:RoundedRectangle(cornerRadius:15))
                .overlay(RoundedRectangle(cornerRadius:15).strokeBorder(.white.opacity(0.12),lineWidth:1)).padding(.bottom,16)
            VStack(alignment:.leading,spacing:5) {
                Text(s.accountName).font(.system(size:12,weight:.semibold)).lineLimit(1)
                Button("退出登录"){s.confirmLogout()}.buttonStyle(.plain).font(.system(size:10)).foregroundStyle(sidebarMute)
            }
            Text("ChentoAI  /  0.4.0").font(.system(size:9)).foregroundStyle(sidebarMute).padding(.top,12)
        }
        .padding(.horizontal,16).padding(.top,56).padding(.bottom,24)
        .frame(width:230).frame(maxHeight:.infinity,alignment:.leading)
        .foregroundStyle(.white)
        .background(sidebarBg)
        .overlay(alignment:.trailing) { Rectangle().fill(hairline).frame(width:1) }
    }
    var auth:some View {
        VStack(alignment:.leading,spacing:16){
            Text(s.signup ? "创建账号":"登录 ChentoAI").font(.system(size:23,weight:.semibold))
            Text("连接你的 AI 工作空间").font(.system(size:13)).foregroundStyle(mute)
            VStack(alignment:.leading,spacing:8) {
                Text("账号").monoLabel()
                TextField(s.signup ? "3–16 位字母或数字":"邮箱或用户名",text:$s.name).field()
                Text("密码").monoLabel().padding(.top,4)
                SecureField("至少 8 位",text:$s.password).field().onSubmit{if !s.signup {s.task{try await s.signIn()}}}
                if s.signup {
                    Text("确认密码").monoLabel().padding(.top,4)
                    SecureField("再次输入密码",text:$s.confirm).field().onSubmit{s.task{try await s.signIn()}}
                }
            }.padding(.top,4)
            Button{s.task{try await s.signIn()}}label:{Text(s.signup ? "注册并登录":"继续").frame(maxWidth:.infinity)}.buttonStyle(Primary(blue:true))
            HStack(spacing:4) {
                Text(s.signup ? "已有账号？":"还没有账号？").font(.system(size:12)).foregroundStyle(mute)
                Button(s.signup ? "去登录":"立即注册"){s.signup.toggle();s.confirm="";s.notice=""}.buttonStyle(Quiet(tint:accent))
            }
        }.padding(32).frame(width:360)
        .background(paper,in:RoundedRectangle(cornerRadius:24))
        .overlay(RoundedRectangle(cornerRadius:24).strokeBorder(hairline,lineWidth:1))
        .shadow(color:accent.opacity(0.08),radius:30,y:15)
    }
    var home:some View {
        ScrollView {
            VStack(alignment:.leading,spacing:18) {
                HStack(spacing:12) {
                    VStack(alignment:.leading,spacing:14) {
                        Text("让灵感，畅通无阻。").font(.system(size:29,weight:.bold))
                        Text(s.usable ? "你的 AI 工作空间已就绪。\n选择喜欢的方式，开始下一次创造。":"从一个好想法开始。\n兑换积分额度，开启你的 AI 工作空间。")
                            .font(.system(size:13)).foregroundStyle(mute).lineSpacing(6)
                        HStack(spacing:7) {
                            Image(systemName:s.usable ? "checkmark.circle.fill":"clock").font(.system(size:11))
                            Text(s.usable ? "授权就绪 · \(s.models.count) 个可用模型":"尚未兑换积分").font(.system(size:11,weight:.medium))
                        }
                        .foregroundStyle(.black)
                        .padding(.horizontal,12).padding(.vertical,8)
                        .background(Color(white:0.94),in:Capsule())
                        Button {if s.usable {s.task{try await s.start()}} else {s.page=1}} label:{
                            Label(s.usable ? "启动 Codex":"兑换积分额度",systemImage:s.usable ? "arrow.up.right":"sparkles")
                        }.buttonStyle(Primary(blue:true)).padding(.top,4)
                    }.frame(maxWidth:.infinity,alignment:.leading)
                    EnergyOrb(ratio:s.ratio)
                }.padding(.horizontal,18).padding(.vertical,4)
                    .background {
                        RoundedRectangle(cornerRadius:18)
                            .fill(LinearGradient(colors:[Color(white:0.975),Color(white:0.945)],startPoint:.leading,endPoint:.trailing))
                            .overlay(RoundedRectangle(cornerRadius:18).strokeBorder(hairline,lineWidth:1))
                    }
                HStack(alignment:.top,spacing:14) {
                    VStack(alignment:.leading,spacing:13) {
                        HStack {FeatureIcon(symbol:"bolt.fill"); Spacer(); Text("剩余额度").font(.system(size:11)).foregroundStyle(mute)}
                        HStack(alignment:.firstTextBaseline,spacing:6) {
                            Text(s.amount(s.me.n("credit"))).font(.system(size:29,weight:.bold,design:.rounded)).minimumScaleFactor(0.6).lineLimit(1)
                            Text("积分").font(.system(size:11)).foregroundStyle(mute)
                            Spacer()
                            Text("\(Int(s.ratio*100))%").font(.system(size:12,weight:.semibold)).foregroundStyle(accent)
                        }
                        UsageBar(ratio:s.ratio,height:6)
                        Text("总额度 "+s.amount(s.me.n("total"))+" 积分").font(.system(size:10)).foregroundStyle(mute)
                    }.card(matchRowHeight:true)
                    VStack(alignment:.leading,spacing:13) {
                        HStack {FeatureIcon(symbol:"crown.fill"); Spacer(); Text("当前套餐").font(.system(size:11)).foregroundStyle(mute)}
                        Text(s.me.s("plan").isEmpty ? "尚未开通":s.me.s("plan")).font(.system(size:23,weight:.bold)).lineLimit(1)
                        Text(s.expiry).font(.system(size:10)).foregroundStyle(mute).lineLimit(2).frame(height:28,alignment:.leading)
                        Button("兑换积分  →"){s.page=1}.buttonStyle(Quiet(tint:accent))
                    }.card(matchRowHeight:true)
                }.fixedSize(horizontal:false,vertical:true)
                if !s.model.isEmpty && !s.models.isEmpty {
                    HStack(spacing:14) {
                        FeatureIcon(symbol:"square.stack.3d.up.fill")
                        VStack(alignment:.leading,spacing:6) {
                            Text("默认模型 · "+s.title).font(.system(size:13,weight:.semibold)).lineLimit(1)
                            Text("启动后可在 Codex 中切换模型").font(.system(size:11)).foregroundStyle(mute)
                        }
                        Spacer()
                        Button {s.terminal()}label:{Label("终端",systemImage:"terminal")}.buttonStyle(Secondary()).disabled(!s.usable)
                        Button {s.testing=true}label:{Label("测试连接",systemImage:"waveform.path")}.buttonStyle(Secondary()).disabled(!s.usable)
                    }.card()
                }
                HStack {
                    Image(systemName:"lock.shield").foregroundStyle(mute)
                    Text("独立工作空间 · 保留原 Codex 配置").font(.system(size:11)).foregroundStyle(mute)
                    Spacer()
                    Button("用原配置启动 ↗"){s.launchOriginal()}.buttonStyle(Quiet())
                }.padding(.horizontal,5)
                if s.me.n("held")>0 || s.me.n("queued")>0 || s.me.n("legacy")>0 {
                    Text("结算中 "+s.amount(s.me.n("held"))+" 积分 · 待生效 \(s.me.n("queued")) 期 · 历史额度 "+s.amount(s.me.n("legacy"))+" 积分").font(.system(size:11)).foregroundStyle(mute)
                }
            }.padding(4)
        }.scrollIndicators(.hidden)
    }
    var wallet:some View {
        ScrollView {
            VStack(alignment:.leading,spacing:12){
                rechargeCard
                VStack(alignment:.leading,spacing:12) {
                    Text("兑换积分额度").font(.system(size:14,weight:.semibold))
                    Text("从卖家处获取积分兑换码，粘贴后即可兑换积分额度。").font(.system(size:12)).foregroundStyle(mute)
                    TextField("RK-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX",text:$s.code).field()
                    HStack {
                        Spacer()
                        Button("确认兑换"){s.redeem()}.buttonStyle(Primary()).disabled(s.code.isEmpty)
                    }
                }.card()
                VStack(alignment:.leading,spacing:11) {
                    Text("套餐说明").font(.system(size:14,weight:.semibold))
                    VStack(alignment:.leading,spacing:7) {
                        planRow("体验版","1,000 积分 / 7 天")
                        planRow("标准版","5,000 积分 / 30 天")
                        planRow("专业版","11,000 积分 / 30 天")
                        planRow("旗舰版","24,000 积分 / 30 天")
                        planRow("自定义","100 – 1,000,000 积分 / 30 天")
                    }.padding(.vertical,4)
                    Text("首次兑换立即生效，到期未用额度失效。本期仍有可用积分时再次充值，积分会累加到当前套餐并顺延有效期；本期用完或到期后再充值将开启新一期。体验版可用模型以当前目录为准。").font(.system(size:12)).foregroundStyle(mute).lineSpacing(2)
                    Text("按实际用量结算，不承诺固定使用次数或时长。未返回完整账单的请求可能暂时占用额度。").font(.system(size:12)).foregroundStyle(mute).lineSpacing(2)
                    Divider().overlay(hairline)
                    if !s.models.isEmpty { billingDetails }
                }.card()
            }
        }
    }
    var rechargeCard:some View {
        let plans=s.me.rows("plans")
        return VStack(alignment:.leading,spacing:12) {
            HStack {
                Text("在线充值").font(.system(size:14,weight:.semibold))
                Spacer()
                if s.paying {
                    HStack(spacing:5) {
                        ProgressView().controlSize(.mini)
                        Text("等待支付结果").font(.system(size:11)).foregroundStyle(mute)
                    }
                }
            }
            if plans.isEmpty {
                Text("在线充值暂未开放，请使用下方积分兑换码兑换额度。").font(.system(size:12)).foregroundStyle(mute)
            } else {
                Text("选择套餐或输入自定义积分后将自动打开 Stripe 结算页面，支持人民币支付。付款成功后积分自动到账。").font(.system(size:12)).foregroundStyle(mute)
                LazyVGrid(columns:Array(repeating:GridItem(.flexible(),spacing:10),count:4),spacing:10) {
                    ForEach(plans.indices,id:\.self) { i in planCard(plans[i]) }
                }
                if !s.me.obj("custom").isEmpty { customCard(s.me.obj("custom")) }
                if s.paying {
                    HStack(spacing:10) {
                        ProgressView().controlSize(.mini)
                        Text("正在等待 Stripe 支付结果…").font(.system(size:12)).foregroundStyle(mute)
                        Spacer()
                        Button("刷新额度"){s.task{try await s.refresh()}}.buttonStyle(Secondary())
                        Button("重新打开支付页面"){s.reopenPayment()}.buttonStyle(Secondary())
                        Button("取消支付"){s.cancelPayment()}.buttonStyle(Quiet())
                    }.padding(.horizontal,12).padding(.vertical,10)
                        .background(fieldBg,in:RoundedRectangle(cornerRadius:12))
                }
            }
        }.card()
    }
    func planCard(_ p:Obj)->some View {
        let active=s.paying && s.payPlan==p.s("id")
        return VStack(alignment:.leading,spacing:6) {
            HStack {
                Text(p.s("name")).font(.system(size:13,weight:.semibold))
                Spacer()
                if active { Image(systemName:"clock.fill").font(.system(size:10)).foregroundStyle(actionBlue) }
            }
            Text(p.n("points").formatted()+" 积分").font(.system(size:12,weight:.medium)).foregroundStyle(ink)
            Text("有效期 \(p.n("days")) 天").font(.system(size:11)).foregroundStyle(mute)
            Spacer(minLength:4)
            Text("¥"+(Double(p.n("cents"))/100).formatted(.number.precision(.fractionLength(2))))
                .font(.system(size:19,weight:.bold,design:.rounded))
            Button(active ? "继续支付":"立即充值"){if active {s.reopenPayment()} else {s.recharge(p)}}
                .buttonStyle(Primary(blue:true)).disabled(s.paying && !active)
        }
        .padding(14).frame(maxWidth:.infinity,alignment:.leading)
        .background(active ? actionBlue.opacity(0.06):fieldBg,in:RoundedRectangle(cornerRadius:14))
        .overlay(RoundedRectangle(cornerRadius:14).strokeBorder(active ? actionBlue.opacity(0.5):hairline,lineWidth:1))
    }
    func customCard(_ c:Obj)->some View {
        let active=s.paying && s.payPlan=="custom"
        let low=max(1,c.n("min")),high=max(low,c.n("max")),rate=max(1,c.n("rateCents")),days=max(1,c.n("days"))
        let text=s.customPoints.trimmingCharacters(in:.whitespacesAndNewlines)
        let points=Int(text)
        let valid=points.map{$0>=low && $0<=high} ?? false
        let unit="¥"+(Double(rate)/100).formatted(.number.precision(.fractionLength(2)))
        return VStack(alignment:.leading,spacing:8) {
            HStack {
                Text("自定义积分").font(.system(size:13,weight:.semibold))
                Spacer()
                if active { Image(systemName:"clock.fill").font(.system(size:10)).foregroundStyle(actionBlue) }
            }
            Text("按需输入积分数量 · 有效期 \(days) 天 · \(unit) / 积分").font(.system(size:11)).foregroundStyle(mute)
            HStack(spacing:10) {
                TextField("输入 \(low.formatted())–\(high.formatted()) 的整数",text:$s.customPoints)
                    .field().frame(maxWidth:280)
                Spacer()
                Text(valid ? "¥"+(Double(points!*rate)/100).formatted(.number.precision(.fractionLength(2))):"—")
                    .font(.system(size:19,weight:.bold,design:.rounded)).foregroundStyle(valid ? ink:mute)
                Button(active ? "继续支付":"立即充值"){if active {s.reopenPayment()} else {s.rechargeCustom()}}
                    .buttonStyle(Primary(blue:true)).disabled(s.paying && !active || (!active && !valid))
            }
        }
        .padding(14).frame(maxWidth:.infinity,alignment:.leading)
        .background(active ? actionBlue.opacity(0.06):fieldBg,in:RoundedRectangle(cornerRadius:14))
        .overlay(RoundedRectangle(cornerRadius:14).strokeBorder(active ? actionBlue.opacity(0.5):hairline,lineWidth:1))
    }
    func planRow(_ name:String,_ detail:String)->some View {
        HStack {
            Text(name).font(.system(size:12,weight:.medium))
            Spacer()
            Text(detail).font(.system(size:12,design:Font.Design.monospaced)).foregroundStyle(mute)
        }
    }
    func billCell(_ m:Obj,_ key:String,fx:Double,rate:Int)->some View {
        let points=m.obj("charges").d(key)
        let official=m.obj("official").isEmpty ? nil : m.obj("official").d(key)
        let text="¥"+(points*Double(rate)/100).formatted(.number.precision(.fractionLength(2)))
        return VStack(alignment:.leading,spacing:2) {
            Text(points.formatted(.number.precision(.fractionLength(0...4)))+"积分 / "+text)
                .font(.system(size:11,weight:.medium,design:Font.Design.monospaced)).foregroundStyle(ink)
                .lineLimit(1).minimumScaleFactor(0.65)
            Text(official.map{"官方 ¥"+($0*fx).formatted(.number.precision(.fractionLength(2)))} ?? "官方 —")
                .font(.system(size:10,design:Font.Design.monospaced)).foregroundStyle(mute)
                .lineLimit(1).minimumScaleFactor(0.7)
        }
    }
    var billingDetails:some View {
        let fx=s.me.obj("rates").d("fx")>0 ? s.me.obj("rates").d("fx"):7.2
        let rate=max(1,s.me.obj("custom").n("rateCents"))
        let unit="¥"+(Double(rate)/100).formatted(.number.precision(.fractionLength(2)))
        let cols=[("输入","input"),("输出","output"),("缓存读取","read"),("缓存短写","short"),("缓存长写","long")]
        return DisclosureGroup("查看模型计费详情 · 每百万 Token") {
            VStack(alignment:.leading,spacing:8) {
                ScrollView(.horizontal,showsIndicators:false) {
                    VStack(alignment:.leading,spacing:0) {
                        HStack(spacing:0) {
                            Text("模型").font(.system(size:11,weight:.semibold)).foregroundStyle(mute).frame(width:132,alignment:.leading)
                            ForEach(cols.indices,id:\.self){ i in
                                Text(cols[i].0).font(.system(size:11,weight:.semibold)).foregroundStyle(mute).frame(width:116,alignment:.leading)
                            }
                        }.padding(.horizontal,10).padding(.vertical,8).background(fieldBg.opacity(0.7))
                        ForEach(s.models.indices,id:\.self){ i in
                            let m=s.models[i]
                            HStack(alignment:.top,spacing:0) {
                                Text(m.s("displayName")).font(.system(size:11,weight:.semibold)).foregroundStyle(ink)
                                    .lineLimit(2).frame(width:132,alignment:.leading).help(m.s("model"))
                                ForEach(cols.indices,id:\.self){ j in
                                    billCell(m,cols[j].1,fx:fx,rate:rate).frame(width:116,alignment:.leading)
                                }
                            }.padding(.horizontal,10).padding(.vertical,7)
                            if i<s.models.count-1 { Rectangle().fill(hairline).frame(height:1) }
                        }
                    }
                    .background(paper,in:RoundedRectangle(cornerRadius:10))
                    .overlay(RoundedRectangle(cornerRadius:10).strokeBorder(hairline,lineWidth:1))
                }
                Text("积分价 = 每百万 Token 消耗积分，并按 \(unit)/积分 折算人民币；官方原价 = 上游公开价（美元）× 汇率 \(fx)。").font(.system(size:11)).foregroundStyle(mute).lineSpacing(2)
            }.padding(.top,4)
        }.font(.system(size:12,weight:.medium))
    }
    var history:some View {
        let rows=s.me.rows("history")
        return VStack(alignment:.leading,spacing:12){
            Text("最近 100 条记录 · 单位为积分").font(.system(size:11)).foregroundStyle(mute)
            if rows.isEmpty {
                VStack(spacing:16) {
                    FeatureIcon(symbol:"chart.bar.xaxis",tint:accent)
                    Text("每一次创造，都有迹可循").font(.system(size:18,weight:.semibold))
                    Text("兑换积分或开始使用后，记录会显示在这里。").font(.system(size:12)).foregroundStyle(mute)
                    Button("前往工作台"){s.page=0}.buttonStyle(Secondary())
                }.frame(maxWidth:.infinity).padding(.vertical,70).card()
            } else {
                ScrollView {
                    LazyVStack(spacing:0) {
                        ForEach(rows.indices,id:\.self){ i in
                            let r=rows[i]
                            HStack{
                                VStack(alignment:.leading,spacing:3){
                                    Text(r.s("kind")+"  "+r.s("model")).font(.system(size:12,weight:.medium)).lineLimit(1)
                                    Text(Date(timeIntervalSince1970:Double(r.n("ts"))).formatted(date:.abbreviated,time:.shortened))
                                        .font(.system(size:11,design:Font.Design.monospaced)).foregroundStyle(mute)
                                }
                                Spacer()
                                Text((r.n("delta")>0 ? "+":"")+s.amount(r.n("delta")))
                                    .font(.system(size:12,weight:.semibold,design:Font.Design.monospaced))
                            }.padding(.vertical,10).padding(.horizontal,14)
                            if i<rows.count-1 { Divider().overlay(hairline) }
                        }
                    }
                    .background(paper,in:RoundedRectangle(cornerRadius:18))
                    .overlay(RoundedRectangle(cornerRadius:18).strokeBorder(hairline,lineWidth:1))
                }
            }
        }
    }
    var body:some View {
        Group {
            if s.signed {
                HStack(spacing:0){
                    sidebar
                    VStack(alignment:.leading,spacing:16){
                        HStack{
                            Text(nav[s.page]).font(.system(size:19,weight:.semibold))
                            Spacer()
                            Button{s.task{try await s.refresh()}}label:{Label("刷新",systemImage:"arrow.clockwise")}.buttonStyle(Quiet())
                        }
                        Group {if s.page==0{home}else if s.page==1{wallet}else{history}}
                            .id(s.page).transition(.opacity.combined(with:.offset(y:reduceMotion ? 0:8)))
                        Spacer(minLength:0)
                        HStack(spacing:8){
                            if s.busy { ProgressView().controlSize(.mini) }
                            if s.failed { Image(systemName:"exclamationmark.circle.fill").foregroundStyle(danger) }
                            Text(s.notice).font(.system(size:12)).foregroundStyle(s.failed ? danger:mute).lineLimit(3).textSelection(.enabled)
                        }.frame(height:30)
                    }.padding(.horizontal,26).padding(.top,44).padding(.bottom,14).frame(maxWidth:.infinity)
                }.background(paper)
            } else {
                ZStack {
                    LinearGradient(colors:[Color(white:0.98),paper],startPoint:.topLeading,endPoint:.bottomTrailing)
                    Circle().fill(Color(white:0.9).opacity(0.55)).frame(width:560,height:560).blur(radius:85).offset(x:-265,y:-130)
                    HStack(spacing:58) {
                        VStack(alignment:.leading,spacing:20) {
                            HStack(spacing:10){Mark(size:36);Text("ChentoAI").font(.system(size:24,weight:.bold))}
                            EnergyOrb().padding(.leading,30).padding(.top,12)
                            Text("好想法，\n值得即刻开始。").font(.system(size:38,weight:.bold)).lineSpacing(5)
                            Text("连接强大模型，释放每一份创造力。\n你的专属 AI 工作空间，已经准备好了。")
                                .font(.system(size:13)).foregroundStyle(mute).lineSpacing(7)
                            HStack(spacing:18) {
                                Label("独立空间",systemImage:"lock.shield")
                                Label("多模型支持",systemImage:"square.stack.3d.up")
                            }.font(.system(size:10)).foregroundStyle(mute).padding(.top,10)
                        }.frame(width:370,alignment:.leading)
                        VStack(spacing:16) {
                            auth
                            HStack(spacing:8){
                                if s.busy { ProgressView().controlSize(.mini) }
                                if s.failed { Image(systemName:"exclamationmark.circle.fill").foregroundStyle(danger) }
                                Text(s.notice).font(.system(size:12)).foregroundStyle(s.failed ? danger:mute).lineLimit(3)
                            }.frame(width:340,height:40)
                        }
                    }
                }

            }
        }.foregroundStyle(ink).ignoresSafeArea().disabled(s.busy)
        .animation(reduceMotion ? nil:.spring(response:0.38,dampingFraction:0.86),value:s.page)
        .animation(reduceMotion ? nil:.easeInOut(duration:0.25),value:s.signed)
        .animation(reduceMotion ? nil:.easeInOut(duration:0.2),value:s.signup)
        .alert("测试当前模型？",isPresented:$s.testing){
            Button("取消",role:.cancel){}
            Button("发送请求"){s.task{try await s.start(test:true)}}
        } message:{Text("将向上游发送一次简短请求，按正常价格结算。")}
    }
}
func menuBarImage(ratio:Double,signed:Bool)->NSImage {
    let width:CGFloat=signed ? 62:72
    let image=NSImage(size:NSSize(width:width,height:18),flipped:false){ rect in
        if !signed {
            let text=NSAttributedString(string:"ChentoAI",attributes:[.font:NSFont.systemFont(ofSize:12,weight:.semibold),.foregroundColor:NSColor.black])
            let size=text.size()
            text.draw(at:NSPoint(x:(rect.width-size.width)/2,y:(rect.height-size.height)/2))
            return true
        }
        let bar=NSRect(x:2,y:4,width:30,height:10)
        let track=NSBezierPath(roundedRect:bar,xRadius:5,yRadius:5)
        track.lineWidth=1.2
        NSColor.black.withAlphaComponent(0.45).setStroke()
        track.stroke()
        let inner=bar.insetBy(dx:2,dy:2)
        let fillWidth=inner.width*CGFloat(max(0,min(1,ratio)))
        if fillWidth>0.5 {
            let clip=NSBezierPath(roundedRect:bar.insetBy(dx:1.6,dy:1.6),xRadius:3.4,yRadius:3.4)
            NSGraphicsContext.saveGraphicsState()
            clip.addClip()
            NSColor.black.setFill()
            NSBezierPath(rect:NSRect(x:inner.minX,y:inner.minY,width:fillWidth,height:inner.height)).fill()
            NSGraphicsContext.restoreGraphicsState()
        }
        let text=NSAttributedString(string:"\(Int((ratio*100).rounded()))%",attributes:[.font:NSFont.monospacedDigitSystemFont(ofSize:11,weight:.medium),.foregroundColor:NSColor.black])
        let size=text.size()
        text.draw(at:NSPoint(x:bar.maxX+4,y:(rect.height-size.height)/2))
        return true
    }
    image.isTemplate=true
    return image
}
struct MenuBarLabel:View {
    @EnvironmentObject var s:Session
    var body:some View {
        Image(nsImage:menuBarImage(ratio:s.ratio,signed:s.signed))
    }
}
struct MenuPanel:View {
    @EnvironmentObject var s:Session
    @Environment(\.openWindow) private var openWindow
    func showWindow(){
        openWindow(id:"relay")
        NSApp.activate(ignoringOtherApps:true)
    }
    var quota:some View {
        VStack(alignment:.leading,spacing:9) {
            HStack(alignment:.lastTextBaseline,spacing:8) {
                Text("\(Int((s.ratio*100).rounded()))%").font(.system(size:25,weight:.semibold,design:Font.Design.monospaced)).foregroundStyle(accent)
                Text(s.me.s("plan").isEmpty ? "尚未开通":s.me.s("plan"))
                    .font(.system(size:11,weight:.medium)).padding(.horizontal,7).padding(.vertical,2)
                Spacer()
                Text(s.amount(s.me.n("credit"))+" / "+s.amount(s.me.n("total")))
                    .font(.system(size:11,design:Font.Design.monospaced)).foregroundStyle(mute)
            }
            UsageBar(ratio:s.ratio,height:4)
            Text(s.expiry).font(.system(size:11)).foregroundStyle(mute)
            if s.me.n("held")>0 {
                Text(s.amount(s.me.n("held"))+" 积分正在结算中").font(.system(size:11)).foregroundStyle(mute)
            }
            if s.me.n("queued")>0 || s.me.n("legacy")>0 {
                Text("待生效 \(s.me.n("queued")) 期 · 历史额度 "+s.amount(s.me.n("legacy"))+" 积分").font(.system(size:11)).foregroundStyle(mute)
            }
        }
    }
    var panel:some View {
        VStack(alignment:.leading,spacing:11) {
            HStack(spacing:8) {
                Mark(size:22)
                Text("ChentoAI").font(.system(size:14,weight:.semibold))
                Spacer()
                if s.signed {
                    Text(s.accountName).font(.system(size:11)).foregroundStyle(mute).lineLimit(1).truncationMode(.middle)
                }
            }
            Rectangle().fill(hairline).frame(height:1)
            if s.signed {
                quota
                Button {
                    s.task{try await s.start()}
                } label: {
                    Text(s.usable ? "启动 Codex":"暂无可用额度").frame(maxWidth:.infinity)
                }.buttonStyle(Primary(blue:true)).disabled(!s.usable)
                Button {
                    s.launchOriginal()
                } label: {
                    Text("还原配置 · 用原配置启动 Codex").frame(maxWidth:.infinity)
                }.buttonStyle(Secondary())
                Rectangle().fill(hairline).frame(height:1)
                HStack {
                    Text("积分兑换码").monoLabel()
                    Spacer()
                    if !s.me.rows("plans").isEmpty {
                        Button("在线充值  →"){s.page=1;showWindow()}.buttonStyle(Quiet(tint:accent))
                    }
                }
                HStack(spacing:8) {
                    TextField("RK-XXXX-...",text:$s.code).field()
                    Button("兑换"){s.redeem()}.buttonStyle(Primary())
                        .disabled(s.code.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty)
                }
                if !s.notice.isEmpty {
                    Text(s.notice).font(.system(size:11)).foregroundStyle(s.failed ? danger:mute).lineLimit(4)
                }
                HStack {
                    Button("打开主窗口"){showWindow()}.buttonStyle(Quiet())
                    Spacer()
                    Button("退出登录"){s.confirmLogout()}.buttonStyle(Quiet())
                }
            } else {
                Text("尚未登录。打开主窗口登录后，这里会显示额度进度。").font(.system(size:12)).foregroundStyle(mute)
                Button {
                    showWindow()
                } label: {
                    Text("打开主窗口登录").frame(maxWidth:.infinity)
                }.buttonStyle(Primary())
            }
        }.padding(14).frame(width:300).background(.white)
    }
    var body:some View {
        panel
    }
}
