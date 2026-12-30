//! The Wasm target must not drag in the database or TCP server of the native target.

use std::process::Command;

#[test]
fn wasm_excludes_the_native_server() {
    let output = Command::new(env!("CARGO"))
        .args(["tree", "--locked", "--offline", "--prefix=none"])
        .args(["-p=inkrivet-worker", "-e=normal", "-f={p} features={f}"])
        .arg("--target=wasm32-unknown-unknown")
        .output()
        .unwrap();
    let stderr = String::from_utf8_lossy(&output.stderr);
    let tree = String::from_utf8_lossy(&output.stdout);
    assert!(tree.contains("inkrivet-core "), "{stderr}");

    for line in tree.lines() {
        let name = line.split(' ').next().unwrap();
        let native = [
            "axum",
            "hyper",
            "inkrivet-api",
            "inkrivet-sqlite",
            "inkrivet-storage",
            "mine",
            "object_store",
            "socket2",
            "sqlx",
        ];
        assert!(!native.contains(&name), "depends on {line}");
        // The Workers SDK uses Tokio's types, but neither its network nor its executor.
        if name == "tokio" {
            let (_, features) = line.split_once("features=").unwrap();
            let mut features = features.trim_end_matches(" (*)").split(',');
            assert!(!features.any(|f| f == "net" || f == "rt"), "{line}");
        }
    }
}
