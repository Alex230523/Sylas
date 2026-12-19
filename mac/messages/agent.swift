import Foundation
import Security
import LocalAuthentication

// Le programme de relève est incorporé à la compilation. Le trousseau ne remet
// jamais les jetons à un chemin de script configurable.
let item: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: "be.sylas.messages.releve",
    kSecAttrAccount as String: "passerelle"
]
func stop(_ message: String) -> Never {
    FileHandle.standardError.write(Data((message+"\n").utf8))
    exit(1)
}
func check(_ status: OSStatus) {
    if status != errSecSuccess { stop("Trousseau indisponible (\(status)). Vérifie le déverrouillage de ta session.") }
}
let mode = CommandLine.arguments.dropFirst().first ?? ""
if mode == "effacer" {
    let code = SecItemDelete(item as CFDictionary)
    if code != errSecItemNotFound { check(code) }
    exit(0)
}
let script = """
import base64, contextlib, sys
ns = {'__name__':'sylas_releve'}
exec(base64.b64decode('\(embeddedSource())'), ns)
try:
    if sys.argv[1] == 'test':
        assert ns['load_state'](None, {'generation':'test'})['accounts'] == {}
        assert ns['NETWORKS']['instagram'] == 'Instagram'
    elif sys.argv[1] == 'configurer':
        with contextlib.redirect_stdout(sys.stderr):
            config = ns['configure'](sys.argv[2])
        sys.stdout.write(ns['json'].dumps(config))
    else:
        ns['background'](ns['Path'](sys.argv[2]))
except ns['Failure'] as e:
    sys.exit(str(e))
except (Exception, KeyboardInterrupt):
    sys.exit('Opération interrompue. Vérifie la configuration.')
"""
let process = Process()
process.executableURL = URL(fileURLWithPath:"/usr/bin/python3")
process.environment = ["PATH":"/usr/bin:/bin", "LC_CTYPE":"UTF-8"]
let pipe = Pipe()
var secret = Data()
var arg = ""
switch mode {
case "test": break
case "configurer":
    guard CommandLine.arguments.count == 3, isatty(STDIN_FILENO) == 1, isatty(STDERR_FILENO) == 1 else {stop("Ouvre un terminal interactif.")}
    arg = CommandLine.arguments[2]
    process.standardOutput = pipe
case "passage":
    var query = item
    query[kSecReturnData as String] = true
    let context = LAContext()
    context.interactionNotAllowed = true
    query[kSecUseAuthenticationContext as String] = context
    var value: CFTypeRef?
    check(SecItemCopyMatching(query as CFDictionary, &value))
    guard let data = value as? Data else {stop("Configure la relève.")}
    secret = data
    arg = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/SYLAS/Relève/etat.json").path
    process.standardInput = pipe
    process.standardOutput = FileHandle.nullDevice
default: stop("Commande inconnue.")
}
process.arguments = ["-I","-B","-c",script,mode,arg]
do { try process.run() } catch {stop("Python 3 indisponible.")}
if mode == "test" {
    process.waitUntilExit()
    exit(process.terminationStatus)
}
if mode == "configurer" {
    secret = pipe.fileHandleForReading.readDataToEndOfFile()
} else {
    do { try pipe.fileHandleForWriting.write(contentsOf:secret) } catch {stop("Relève indisponible.")}
    pipe.fileHandleForWriting.closeFile()
}
process.waitUntilExit()
guard process.terminationStatus == 0 else {exit(1)}
if mode == "configurer" {
    guard !secret.isEmpty else {stop("Configuration incomplète.")}
    let changes = [kSecValueData as String:secret]
    let status = SecItemUpdate(item as CFDictionary, changes as CFDictionary)
    if status == errSecItemNotFound {
        var entry = item
        entry[kSecValueData as String] = secret
        entry[kSecAttrLabel as String] = "SYLAS · relève des messages"
        check(SecItemAdd(entry as CFDictionary,nil))
    } else {check(status)}
    print("Configuration enregistrée dans le trousseau du Mac.")
}
