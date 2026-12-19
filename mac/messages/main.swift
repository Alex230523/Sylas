import AppKit

// Service lancé à la demande. Aucune écoute des notifications ou des applications.
final class Provider: NSObject {
    @objc func shareSelection(_ input: NSPasteboard, userData: String?, error: AutoreleasingUnsafeMutablePointer<NSString?>) {
        guard let text = input.string(forType: .string)?.trimmingCharacters(in: .whitespacesAndNewlines),
              !text.isEmpty, text.utf16.count <= 4000 else {
            error.pointee = "Sélectionne entre 1 et 4 000 caractères."
            return
        }
        let alert = NSAlert()
        alert.messageText = "Partager avec SYLAS"
        alert.informativeText = "Choisis la source. La sélection remplacera le presse-papiers local pendant 90 secondes au maximum. Colle-la dans Extrait avec ⌘V, puis vérifie avant d’enregistrer."
        let choice = NSPopUpButton(frame: NSRect(x: 0, y: 0, width: 240, height: 28))
        choice.addItems(withTitles: ["WhatsApp", "Messenger", "Instagram", "LinkedIn"])
        alert.accessoryView = choice
        alert.addButton(withTitle: "Copier et ouvrir SYLAS")
        alert.addButton(withTitle: "Annuler")
        NSApp.activate(ignoringOtherApps: true)
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        guard let source = choice.titleOfSelectedItem,
              let base = Bundle.main.object(forInfoDictionaryKey: "SylasOrigin") as? String,
              var target = URLComponents(string: base), target.scheme == "https",
              target.host != nil, target.user == nil, target.password == nil else {
            error.pointee = "Adresse SYLAS incorrecte."
            return
        }
        target.path = "/messages"
        target.queryItems = [URLQueryItem(name: "partage", value: source)]
        let board = NSPasteboard.general
        board.prepareForNewContents(with: .currentHostOnly)
        guard board.setString(text, forType: .string) else {
            error.pointee = "Impossible de copier cet extrait."
            return
        }
        let version = board.changeCount
        DispatchQueue.main.asyncAfter(deadline: .now() + 90) {
            if NSPasteboard.general.changeCount == version { NSPasteboard.general.clearContents() }
        }
        guard let url = target.url, NSWorkspace.shared.open(url) else {
            if board.changeCount == version { board.clearContents() }
            error.pointee = "Impossible d’ouvrir SYLAS."
            return
        }
    }
}

let app = NSApplication.shared
let provider = Provider()
app.setActivationPolicy(.accessory)
app.servicesProvider = provider
app.run()
