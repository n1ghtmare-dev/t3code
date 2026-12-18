// @effect-diagnostics nodeBuiltinImport:off -- Electron encrypts this small private configuration in the main process.
import * as Electron from "electron";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeCrypto from "node:crypto";

const file = () => NodePath.join(Electron.app.getPath("userData"), "fork-telegram-v1.bin");
export function telegramVault(platform: NodeJS.Platform) {
  function storage() {
    const safe = Electron.safeStorage;
    if (
      !safe.isEncryptionAvailable() ||
      (platform === "linux" && safe.getSelectedStorageBackend() === "basic_text")
    )
      throw new Error("Secure storage unavailable");
    return safe;
  }
  return {
    nonce: () => NodeCrypto.randomBytes(24).toString("base64url"),
    read: () =>
      NodeFS.existsSync(file()) ? storage().decryptString(NodeFS.readFileSync(file())) : null,
    write: (value: string | null) => {
      const target = file();
      if (value === null) {
        NodeFS.rmSync(target, { force: true });
        return;
      }
      const buffer = storage().encryptString(value);
      const temp = target + ".tmp";
      NodeFS.writeFileSync(temp, buffer, { mode: 0o600 });
      NodeFS.renameSync(temp, target);
    },
  };
}
