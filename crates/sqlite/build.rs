// Without this, Cargo does not recompile when a migration file is added.
fn main() {
    println!("cargo:rerun-if-changed=../../migrations/shared");
}
