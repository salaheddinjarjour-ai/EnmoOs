import Capacitor
import UIKit
import WebKit

/*
 * ENMO OS's one screen: Capacitor's web view on app.enmo.marketing, plus what a web page can't do
 * inside an app on its own:
 *  - the launch screen stays until the web app has drawn its first screen, so the app never opens
 *    on a blank page while the web app checks the session;
 *  - files the web app saves (EnmoLab takes and zips, media plans, logos) open the share sheet, to
 *    save to Files or Photos or send on; a bare web view drops them;
 *  - a swipe from the left edge goes back, like any iPhone app.
 */
final class EnmoBridgeViewController: CAPBridgeViewController {
    private let navigation = NavigationHandler()
    private var launchCover: UIView?

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        guard let webView else { return }
        // The web app's own background (--color-void in apps/web/src/app/globals.css).
        let void = UIColor { traits in
            traits.userInterfaceStyle == .dark
                ? UIColor(red: 0x0F / 255, green: 0x15 / 255, blue: 0x12 / 255, alpha: 1)
                : UIColor(red: 0xF3 / 255, green: 0xF6 / 255, blue: 0xF4 / 255, alpha: 1)
        }
        webView.backgroundColor = void
        webView.scrollView.backgroundColor = void
        webView.allowsBackForwardNavigationGestures = true
        navigation.attach(to: webView, presenter: self) { [weak self] in self?.dropLaunchCover() }
        coverUntilDrawn(webView)
    }

    /// The launch screen's picture (LaunchScreen.storyboard) over the web view, in the same place.
    private func coverUntilDrawn(_ webView: WKWebView) {
        let cover = UIImageView(image: UIImage(named: "Splash"))
        cover.contentMode = .scaleAspectFill
        cover.translatesAutoresizingMaskIntoConstraints = false
        webView.addSubview(cover)
        NSLayoutConstraint.activate([
            cover.topAnchor.constraint(equalTo: webView.topAnchor),
            cover.bottomAnchor.constraint(equalTo: webView.bottomAnchor),
            cover.leadingAnchor.constraint(equalTo: webView.leadingAnchor),
            cover.trailingAnchor.constraint(equalTo: webView.trailingAnchor),
        ])
        launchCover = cover
        // However the page fares, the cover doesn't outstay this.
        DispatchQueue.main.asyncAfter(deadline: .now() + 12) { [weak self] in self?.dropLaunchCover() }
    }

    private func dropLaunchCover() {
        guard let cover = launchCover else { return }
        launchCover = nil
        UIView.animate(withDuration: 0.25, delay: 0, options: .curveEaseOut) {
            cover.alpha = 0
        } completion: { _ in
            cover.removeFromSuperview()
        }
    }
}

/// Stands in front of Capacitor's navigation delegate: takes downloads and watches for the first
/// drawn screen, and passes everything else on to Capacitor unchanged.
final class NavigationHandler: NSObject, WKNavigationDelegate, WKDownloadDelegate {
    private weak var capacitor: WKNavigationDelegate?
    private weak var presenter: UIViewController?
    private var onFirstScreen: (() -> Void)?
    private var destinations: [ObjectIdentifier: URL] = [:]

    func attach(to webView: WKWebView, presenter: UIViewController, onFirstScreen: @escaping () -> Void) {
        capacitor = webView.navigationDelegate
        self.presenter = presenter
        self.onFirstScreen = onFirstScreen
        webView.navigationDelegate = self
    }

    // MARK: What this class doesn't answer goes to Capacitor

    override func responds(to aSelector: Selector!) -> Bool {
        super.responds(to: aSelector) || capacitor?.responds(to: aSelector) == true
    }

    override func forwardingTarget(for aSelector: Selector!) -> Any? {
        capacitor?.responds(to: aSelector) == true ? capacitor : super.forwardingTarget(for: aSelector)
    }

    // MARK: Navigation

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        // The web app saves files through a link with `download`: here that is a download.
        if navigationAction.shouldPerformDownload {
            decisionHandler(.download)
            return
        }
        if capacitor?.webView?(webView, decidePolicyFor: navigationAction, decisionHandler: decisionHandler) == nil {
            decisionHandler(.allow)
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        // A file the web view can't show, or one its server sends as an attachment, is saved.
        let disposition = (navigationResponse.response as? HTTPURLResponse)?
            .value(forHTTPHeaderField: "Content-Disposition")?.lowercased() ?? ""
        if !navigationResponse.canShowMIMEType || disposition.hasPrefix("attachment") {
            decisionHandler(.download)
            return
        }
        if capacitor?.webView?(webView, decidePolicyFor: navigationResponse, decisionHandler: decisionHandler) == nil {
            decisionHandler(.allow)
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        capacitor?.webView?(webView, didFinish: navigation)
        waitForFirstScreen(in: webView)
    }

    /// The web app checks the session before it draws anything. The first screen is its loading
    /// screen, the sign-in form, a page, or the offline page (www/index.html); ten seconds at most.
    private func waitForFirstScreen(in webView: WKWebView, attempt: Int = 0) {
        guard onFirstScreen != nil else { return }
        let drawn = "document.querySelector('[role=status], main, form, h1') !== null"
        webView.evaluateJavaScript(drawn) { [weak self, weak webView] result, _ in
            guard let self, let webView, let done = self.onFirstScreen else { return }
            if result as? Bool == true || attempt >= 100 {
                self.onFirstScreen = nil
                done()
            } else {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
                    self.waitForFirstScreen(in: webView, attempt: attempt + 1)
                }
            }
        }
    }

    // MARK: Downloads

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        // A folder of its own for each file, so the file keeps the name the web app gave it.
        let folder = FileManager.default.temporaryDirectory
            .appendingPathComponent("Downloads", isDirectory: true)
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        } catch {
            completionHandler(nil)
            return
        }
        let name = suggestedFilename.replacingOccurrences(of: "/", with: "-")
        let file = folder.appendingPathComponent(name.isEmpty ? "ENMO file" : name)
        destinations[ObjectIdentifier(download)] = file
        completionHandler(file)
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let file = destinations.removeValue(forKey: ObjectIdentifier(download)) else { return }
        share(file)
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let file = destinations.removeValue(forKey: ObjectIdentifier(download)) {
            try? FileManager.default.removeItem(at: file.deletingLastPathComponent())
        }
        let arabic = Bundle.main.preferredLocalizations.first == "ar"
        let alert = UIAlertController(
            title: arabic ? "تعذّر حفظ الملف" : "Couldn’t save the file",
            message: arabic ? "تحقّق من اتصالك بالإنترنت وحاول مرة أخرى." : "Check your connection and try again.",
            preferredStyle: .alert
        )
        alert.addAction(UIAlertAction(title: arabic ? "إغلاق" : "Close", style: .cancel))
        topPresenter()?.present(alert, animated: true)
    }

    /// The share sheet: Save to Files, Save Image or Video, WhatsApp, AirDrop… The copy here goes
    /// once the sheet closes; whatever the person saved has been copied out by then.
    private func share(_ file: URL) {
        guard let presenter = topPresenter() else { return }
        let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        sheet.completionWithItemsHandler = { _, _, _, _ in
            try? FileManager.default.removeItem(at: file.deletingLastPathComponent())
        }
        if let popover = sheet.popoverPresentationController {
            popover.sourceView = presenter.view
            popover.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.maxY, width: 0, height: 0)
        }
        presenter.present(sheet, animated: true)
    }

    private func topPresenter() -> UIViewController? {
        var top = presenter
        while let shown = top?.presentedViewController {
            top = shown
        }
        return top
    }
}
