// Dates are Gregorian civil dates, independent of the device time zone.
// Months are 1-based. Day zero was Thursday, 1970-01-01.
const INVALID: i32 = i32::MIN;
const BEFORE_MONTH: [i32; 12] = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

fn leap(y: i32) -> bool {
    y % 4 == 0 && (y % 100 != 0 || y % 400 == 0)
}

#[cfg_attr(target_arch = "wasm32", no_mangle)]
pub extern "C" fn days_in_month(y: i32, m: i32) -> i32 {
    match m {
        2 => 28 + i32::from(leap(y)),
        4 | 6 | 9 | 11 => 30,
        1..=12 => 31,
        _ => 0,
    }
}

#[cfg_attr(target_arch = "wasm32", no_mangle)]
pub extern "C" fn epoch_day(y: i32, m: i32, d: i32) -> i32 {
    if !(100..=9999).contains(&y) || !(1..=days_in_month(y, m)).contains(&d) {
        return INVALID;
    }
    let prev = y - 1;
    let years = prev * 365 + prev / 4 - prev / 100 + prev / 400;
    let Some(&before) = BEFORE_MONTH.get((m - 1) as usize) else {
        return INVALID;
    };
    let offset = before + i32::from(m > 2 && leap(y));
    years + offset + d - 719_163
}

#[cfg_attr(target_arch = "wasm32", no_mangle)]
pub extern "C" fn grid_monday(y: i32, m: i32) -> i32 {
    let first = epoch_day(y, m, 1);
    if first == INVALID {
        return INVALID;
    }
    first - (first + 3).rem_euclid(7)
}

// A 31st-of-the-month payment moves to the last day of a shorter month.
// Always base the following occurrence on the original start day.
#[cfg_attr(target_arch = "wasm32", no_mangle)]
pub extern "C" fn recurring_day(
    y: i32,
    m: i32,
    d: i32,
    step: i32,
    target_y: i32,
    target_m: i32,
) -> i32 {
    if !matches!(step, 1 | 3 | 6 | 12)
        || epoch_day(y, m, d) == INVALID
        || epoch_day(target_y, target_m, 1) == INVALID
    {
        return 0;
    }
    let elapsed = (target_y - y) * 12 + target_m - m;
    if elapsed < 0 || elapsed % step != 0 {
        return 0;
    }
    d.min(days_in_month(target_y, target_m))
}

pub const LEADS: [i32; 7] = [0, 5, 10, 15, 30, 60, 1440];

// Signed wall-clock minutes relative to midnight of the event's date.
// Daylight-saving and time zone conversion belong to the device.
#[cfg_attr(target_arch = "wasm32", no_mangle)]
pub extern "C" fn alarm_minute(hour: i32, minute: i32, lead: i32) -> i32 {
    if !(0..24).contains(&hour) || !(0..60).contains(&minute) || !LEADS.contains(&lead) {
        return INVALID;
    }
    hour * 60 + minute - lead
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn dates_and_week_boundaries() {
        assert_eq!(epoch_day(1970, 1, 1), 0);
        assert_eq!(epoch_day(2000, 2, 29), 11016);
        assert_eq!(epoch_day(2100, 2, 29), INVALID);
        assert_eq!(epoch_day(2028, 0, 0), INVALID);
        assert_eq!(grid_monday(2026, 1), epoch_day(2025, 12, 29));
    }
    #[test]
    fn bills_return_to_original_day() {
        assert_eq!(recurring_day(2028, 1, 31, 1, 2028, 2), 29);
        assert_eq!(recurring_day(2028, 1, 31, 1, 2028, 3), 31);
        assert_eq!(recurring_day(2028, 1, 31, 3, 2028, 3), 0);
        assert_eq!(recurring_day(2028, 1, 31, 3, 2028, 4), 30);
        assert_eq!(recurring_day(2028, 1, 31, 0, 2028, 4), 0);
    }
    #[test]
    fn alarms_can_cross_midnight() {
        assert_eq!(alarm_minute(0, 5, 15), -10);
        assert_eq!(alarm_minute(8, 0, 1440), -960);
        assert_eq!(alarm_minute(24, 0, 0), INVALID);
    }
}
