use crate::ledger::{Fund, Ledger, MAX_VND};
use crate::LEADS;
use std::cell::Cell;

// Each synchronous pass has its own reset. Only numeric data crosses the
// boundary. No JSON, event descriptions or JS pointers enter the module.
thread_local! {
    static BOOK: Cell<Ledger> = const {Cell::new(Ledger {
        period: 0, income: 0, expense: 0,
        funds: [Fund {available: 0, spent: 0}; 2],
    })};
}

fn read() -> Ledger {
    BOOK.try_with(Cell::get).unwrap_or_default()
}
fn write(value: Ledger) {
    let _ = BOOK.try_with(|book| book.set(value));
}

#[no_mangle]
pub extern "C" fn reset(period: u32) {
    write(Ledger {
        period,
        ..Default::default()
    });
}

#[no_mangle]
pub extern "C" fn post(date: u32, kind: u32, from: usize, to: usize, amount: f64) -> bool {
    let mut ledger = read();
    let vnd = amount as i64;
    if amount != vnd as f64 || !ledger.post(date, kind, from, to, vnd) {
        return false;
    }
    write(ledger);
    true
}

#[no_mangle]
pub extern "C" fn max_amount() -> f64 {
    MAX_VND as f64
}
#[no_mangle]
pub extern "C" fn income() -> f64 {
    read().income as f64
}
#[no_mangle]
pub extern "C" fn expense() -> f64 {
    read().expense as f64
}
#[no_mangle]
pub extern "C" fn available(fund: usize) -> f64 {
    read().funds.get(fund).map_or(0, |f| f.available) as f64
}
#[no_mangle]
pub extern "C" fn spent(fund: usize) -> f64 {
    read().funds.get(fund).map_or(0, |f| f.spent) as f64
}
#[no_mangle]
pub extern "C" fn lead(index: usize) -> i32 {
    LEADS.get(index).copied().unwrap_or(-1)
}
