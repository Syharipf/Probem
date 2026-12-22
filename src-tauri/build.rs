use std::process::Command;

fn main() {
    if cfg!(feature = "host") {
        for path in [
            "src",
            "public",
            "index.html",
            "vite.config.ts",
            "package.json",
            "bun.lock",
            "tsconfig.json",
        ] {
            println!("cargo:rerun-if-changed=../{path}");
        }
        let out = std::env::var("OUT_DIR").unwrap();
        let status = Command::new("bun")
            .args([
                "run",
                "build:host",
                "--outDir",
                &format!("{out}/host-ui"),
                "--emptyOutDir",
            ])
            .current_dir("..")
            .status()
            .expect("Bun is required to build the hosted UI");
        assert!(status.success(), "Hosted UI build failed");
    }
    // The Tauri dev CLI disables custom-protocol and starts Vite for hot reload.
    // Standalone Cargo runs embed the same assets as packaged builds.
    if cfg!(feature = "custom-protocol") {
        for path in [
            "src",
            "public",
            "index.html",
            "package.json",
            "bun.lock",
            "tsconfig.json",
        ] {
            println!("cargo:rerun-if-changed=../{path}");
        }
        let status = Command::new("bun")
            .args(["run", "build"])
            .current_dir("..")
            .status()
            .expect("Bun is required to build the desktop frontend");
        assert!(
            status.success(),
            "Frontend build failed. Run bun install --frozen-lockfile in the project root."
        );
    }
    let manifest = tauri_build::AppManifest::new().commands(&[
        "workspace",
        "projects",
        "cloud_login",
        "cloud_email_login",
        "cloud_signup",
        "cloud_status",
        "cloud_logout",
        "cloud_rpc",
        "cloud_watch",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
        .expect("failed to configure desktop application");
}
