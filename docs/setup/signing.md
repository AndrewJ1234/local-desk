# Signing release builds (owner, one-time)

`pnpm tauri build` is configured to sign the macOS bundle with a local,
self-signed certificate named `big-app local`. Create it once per machine:

1. Open **Keychain Access → Certificate Assistant → Create a Certificate…**
2. Name: `big-app local`
3. Identity Type: **Self Signed Root**
4. Certificate Type: **Code Signing**
5. Create it, then confirm it is visible:

   ```sh
   security find-identity -v -p codesigning
   ```

   The output must include `"big-app local"`.

Then build and verify:

```sh
pnpm tauri build
codesign -dv --verbose=2 src-tauri/target/release/bundle/macos/big-app.app
```

The `codesign` output must show `Authority=big-app local`.

This certificate is for local use only; it is not notarized and is not
suitable for distributing the app to other machines.
