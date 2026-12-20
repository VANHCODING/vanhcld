// The app accepts up to 5,000 whole-VND records. Even at the per-record
// maximum the sum stays below 2^53 and converts to a JS Number exactly.
pub const MAX_VND: i64 = 999_999_999_999;

#[derive(Default, Clone, Copy)]
pub struct Fund {
    pub available: i64,
    pub spent: i64,
}

#[derive(Default, Clone, Copy)]
pub struct Ledger {
    // 0 means the input has already been filtered. YYYY00 means a full year.
    pub period: u32,
    pub income: i64,
    pub expense: i64,
    pub funds: [Fund; 2],
}

impl Ledger {
    pub fn post(&mut self, date: u32, kind: u32, from: usize, to: usize, amount: i64) -> bool {
        if !(1..=MAX_VND).contains(&amount) || from >= self.funds.len() {
            return false;
        }
        let record_period = match self.period {
            0 => 0,
            p if p % 100 == 0 => date / 100 * 100,
            _ => date,
        };
        if record_period > self.period {
            return true;
        }
        let current = record_period == self.period;
        match kind {
            1 => {
                self.funds[from].available += amount;
                if current {
                    self.income += amount;
                }
            }
            2 if current => {
                self.funds[from].spent += amount;
                self.expense += amount;
            }
            2 => self.funds[from].available -= amount,
            3 if to < self.funds.len() && to != from => {
                self.funds[from].available -= amount;
                self.funds[to].available += amount;
            }
            _ => return false,
        }
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn transfers_do_not_inflate_income_or_spending() {
        let mut l = Ledger {
            period: 202801,
            ..Default::default()
        };
        assert!(l.post(202712, 1, 0, 0, 100));
        assert!(l.post(202712, 2, 0, 0, 20));
        assert!(l.post(202801, 3, 0, 1, 30));
        assert!(l.post(202801, 2, 1, 0, 15));
        assert!(l.post(202802, 1, 0, 0, 50));
        assert_eq!((l.income, l.expense), (0, 15));
        assert_eq!(
            (l.funds[0].available, l.funds[1].available, l.funds[1].spent),
            (50, 30, 15)
        );
    }
    #[test]
    fn max_ledger_round_trips_to_js_exactly() {
        let mut l = Ledger::default();
        for _ in 0..5000 {
            assert!(l.post(0, 1, 0, 0, MAX_VND));
        }
        assert_eq!(l.income as f64 as i64, 5000 * MAX_VND);
        assert!(!l.post(0, 1, 0, 0, MAX_VND + 1));
    }
}
