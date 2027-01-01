import UIKit

/// A scene keeps its online take while the person visits the local editor.
final class MakeMobile: UIViewController, UIDocumentPickerDelegate {
    let make = Make()
    var onExit: () -> Void = {}
    private let status = UILabel()
    private var exporting: CheckedContinuation<Bool, Never>?
    private var confirming: CheckedContinuation<Bool, Never>?

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "tune.build"
        view.backgroundColor = .systemBackground
        navigationItem.leftBarButtonItem = UIBarButtonItem(title: "Studio", style: .plain,
                                                           target: self, action: #selector(done))
        navigationItem.rightBarButtonItems = [
            UIBarButtonItem(barButtonSystemItem: .refresh, target: self, action: #selector(refresh)),
            UIBarButtonItem(image: UIImage(systemName: "person.crop.circle"), style: .plain,
                            target: self, action: #selector(account))
        ]
        navigationItem.rightBarButtonItems?.last?.accessibilityLabel = "Account"
        status.textColor = .secondaryLabel
        status.textAlignment = .center
        status.numberOfLines = 0
        status.font = .preferredFont(forTextStyle: .footnote)
        status.adjustsFontForContentSizeCategory = true
        let web = make.view
        web.scrollView.contentInsetAdjustmentBehavior = .never
        let area = view.safeAreaLayoutGuide
        for item in [status, web] {
            item.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(item)
        }
        NSLayoutConstraint.activate([
            status.topAnchor.constraint(equalTo: area.topAnchor),
            status.leadingAnchor.constraint(equalTo: area.leadingAnchor, constant: 12),
            status.trailingAnchor.constraint(equalTo: area.trailingAnchor, constant: -12),
            web.topAnchor.constraint(equalTo: status.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: area.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: area.trailingAnchor),
            web.bottomAnchor.constraint(equalTo: area.bottomAnchor)
        ])
        make.onStatus = { [weak self] text in self?.status.text = text }
        make.onConfirm = { [weak self] message in await self?.confirm(message) == true }
        make.onSave = { [weak self] url in await self?.save(url) == true }
        make.openBrowser = { [weak self] url in
            Task {
                if await self?.confirm("Open tune.build in your default browser?") == true {
                    await UIApplication.shared.open(url)
                }
            }
        }
    }

    @objc func done() {
        guard presentedViewController == nil else { return }
        make.hide()
        dismiss(animated: true) { [weak self] in self?.onExit() }
    }

    @objc private func account() { make.open(.account) }
    @objc private func refresh() {
        Task {
            guard !make.busy else { return }
            if !make.loaded { make.reload(); return }
            if await confirm("Reload tune.build? Unsaved changes on this page will be lost.") { make.reload() }
        }
    }

    private func confirm(_ message: String) async -> Bool {
        guard view.window != nil, presentedViewController == nil, confirming == nil else { return false }
        return await withCheckedContinuation { continuation in
            confirming = continuation
            let alert = UIAlertController(title: "tune.build", message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { [weak self] _ in self?.finish(false) })
            alert.addAction(UIAlertAction(title: "Continue", style: .default) { [weak self] _ in self?.finish(true) })
            present(alert, animated: true)
        }
    }

    private func finish(_ confirmed: Bool) {
        confirming?.resume(returning: confirmed)
        confirming = nil
    }

    private func save(_ file: URL) async -> Bool {
        guard view.window != nil, presentedViewController == nil, exporting == nil else { return false }
        return await withCheckedContinuation { continuation in
            exporting = continuation
            let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
            picker.delegate = self
            present(picker, animated: true)
        }
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { finishExport(false) }
    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        finishExport(!urls.isEmpty)
    }

    private func finishExport(_ saved: Bool) {
        exporting?.resume(returning: saved)
        exporting = nil
    }

    func close() {
        make.close()
        finishExport(false)
        finish(false)
    }
}
