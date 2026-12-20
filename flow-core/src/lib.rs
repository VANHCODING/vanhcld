//! Calendar and cash-flow rules shared by the WebAssembly UI and Android.
mod calendar;
pub use calendar::*;

#[cfg(any(target_arch = "wasm32", test))]
mod ledger;
#[cfg(target_arch = "wasm32")]
mod wasm;
