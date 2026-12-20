# Vanh Flow — Lịch cá nhân & quản lý thu chi

Vanh Flow là tên mới của Nhịp. Khóa localStorage `nhip.personal.v1` và định dạng JSON `app: "nhip"` được giữ nguyên để tiếp tục dùng dữ liệu và bản sao lưu cũ trên cùng địa chỉ web.

Vanh Flow 1.2.0 dùng HTML, CSS và JavaScript cho giao diện. Phần xử lý ngày, kỳ thu chi, số dư quỹ và mốc nhắc nằm trong [thư viện Rust](flow-core/src). Trang dùng WebAssembly đã đóng gói sẵn nên có thể chạy trực tiếp trên GitHub Pages.

### Cập nhật phần Rust

Cài Rust và thêm đích biên dịch bằng `rustup target add wasm32-unknown-unknown`. Chạy `cargo test --manifest-path flow-core/Cargo.toml`, `npm run build:core` rồi `npm test`. Lệnh build nhúng WebAssembly vào `assets/flow-wasm.js` để trình duyệt tải như tệp tĩnh và ứng dụng dùng được khi ngoại tuyến. Chỉ sửa mã nguồn Rust rồi tạo lại tệp này. Nếu có dự án Android bên cạnh, lệnh build cũng chép mô-đun và `assets/core.js` vào giao diện Android.

## Đồng bộ giữa web và Android

1. Mở bản web ở địa chỉ quen dùng. Sao lưu dữ liệu trên từng thiết bị trước lần ghép nối đầu tiên.
2. Chọn biểu tượng đám mây **Đồng bộ**, dán mã ghép nối riêng rồi chọn **Kết nối và gộp dữ liệu**. Sau khi hiện **Đã đồng bộ**, lặp lại trên các thiết bị còn lại với cùng mã. Giữ kín mã vì ai có mã đều đọc và thay đổi được dữ liệu.
3. Ứng dụng gộp theo ID, bao gồm lịch, mốc nhắc, thu chi, ngân sách và khoản định kỳ. Các mục được tạo độc lập có ID khác nhau sẽ được giữ riêng. Giao diện, tùy chọn lịch âm, bản nháp và thời điểm sao lưu giữ riêng trên từng thiết bị.
4. Khi đang mở, ứng dụng gửi thay đổi sau khi lưu và kiểm tra bản mới khoảng 20 giây một lần. Lúc mất mạng, dữ liệu vẫn lưu cục bộ. Mở lại ứng dụng khi có mạng để cập nhật. Trên Android, mở ứng dụng để nhận lịch mới và cho phép thông báo. Web chỉ thiết lập mốc nhắc cho app.
5. Nếu hai nơi sửa cùng một mục theo hai cách khác nhau, mở **Đồng bộ** và chọn phiên bản cần giữ. Thao tác xóa và nhập thay thế cũng đồng bộ. Hãy giữ tệp sao lưu riêng để có thể khôi phục.
6. **Ngắt kết nối** gỡ khóa ở thiết bị hiện tại. Bản trên máy và trên dịch vụ vẫn còn. Khi ghép lại, các mục còn trên máy sẽ được gộp lại.

Dữ liệu đồng bộ được mã hóa bằng AES-GCM trên thiết bị. Máy chủ lưu bản mã hóa mới nhất và số phiên bản. Mã ghép nối không nằm trong tệp xuất hoặc mã web. Thiết bị đã kết nối lưu khóa và bản đối chiếu trong IndexedDB cùng với dữ liệu cục bộ của ứng dụng.

## Chạy ngay

```sh
npm start
```

Mở `http://127.0.0.1:4173`. Lệnh này chỉ cần Node.js 20 trở lên; **không cần `npm install`**. Máy chủ xem thử chỉ lắng nghe trên máy hiện tại và phục vụ tệp trong danh sách công khai. Thay cổng bằng biến môi trường `PORT` nếu cần.

Dùng máy chủ xem thử hoặc GitHub Pages để trình duyệt cấp vùng lưu ổn định. Dữ liệu của địa chỉ xem thử và bản GitHub Pages nằm ở hai vùng khác nhau. Dùng xuất và nhập tệp để chuyển dữ liệu.

## Đưa lên GitHub Pages

### Cách đơn giản: xuất bản từ nhánh

1. Đưa mã nguồn vào repository GitHub của bạn (giữ nguyên cấu trúc tệp).
2. Vào **Settings → Pages → Build and deployment**.
3. Chọn **Deploy from a branch**, chọn nhánh chứa mã nguồn (`main` hoặc `master`) và thư mục **`/(root)`**, rồi Save.
4. Chờ GitHub xuất bản và mở URL hiển thị tại trang Pages.

### Cách có kiểm thử tự động: GitHub Actions

1. Vào **Settings → Pages → Source → GitHub Actions**.
2. Workflow `.github/workflows/pages.yml` chạy khi đẩy lên `main`/`master`, hoặc bấm **Actions → Test and deploy GitHub Pages → Run workflow**.
3. Workflow chạy kiểm thử rồi đóng gói các tệp công khai trong [danh sách xuất bản](scripts/public-files.cjs). Tác vụ xuất bản riêng nhận quyền triển khai và tải gói lên môi trường `github-pages`.

Chế độ trên thiết bị chạy ngay với tệp tĩnh. Tất cả đường dẫn tài nguyên là tương đối, hoạt động cả ở trang gốc và đường dẫn `username.github.io/repository/`. Lịch và Tổng quan thu chi chuyển ngay trong cùng trang và giữ nguyên URL. Liên kết cũ có `#calendar`/`#dashboard` vẫn mở đúng mục.

Bản hiện tại dùng [GitHub Pages](https://vanhcoding.github.io/vanhcld/).

## Tính năng

- Lưới 42 ngày, bắt đầu thứ Hai; chọn tháng/năm nhanh, nút Hôm nay; mũi tên bàn phím để di chuyển, Enter/Space để mở ngày.
- Âm lịch Việt Nam UTC+7, tháng nhuận, Can Chi; các ngày lễ dương lịch và âm lịch lặp lại đúng năm, phân biệt bằng badge vàng.
- Thêm, sửa, xóa sự kiện có giờ, nhãn màu, ghi chú; sự kiện không có giờ được coi là cả ngày.
- Danh sách sự kiện và thu chi trong chi tiết ngày phân trang 20 mục, có Trước/Tiếp; giữ nguyên bản nháp khi chuyển trang. Ngày nhiều dữ liệu không dựng hàng nghìn dòng cùng lúc.
- Chọn mục chi hoặc nguồn thu và quỹ khi ghi giao dịch. Lịch hiển thị thu trừ chi theo ngày (`-200k`, `+1.5tr`, `0đ`).
- Chọn **Chuyển quỹ** trong biểu mẫu thu chi để cập nhật số dư của hai quỹ bằng một giao dịch. Chuyển quỹ giữ nguyên tổng thu, tổng chi và tổng số dư. Bộ lọc quỹ tìm được khoản chuyển ở cả hai quỹ.
- Mở **Tổng thu**, **Tổng chi** hoặc **Số dư** để xem số tiền chính xác theo nguồn thu, danh mục chi hoặc số dư cộng dồn của từng quỹ đến cuối kỳ. Có biểu đồ theo danh mục và dòng tiền, tìm kiếm không dấu, bộ lọc và phân trang 20 giao dịch.
- Trên màn hình nhỏ, chấm tròn đánh dấu sự kiện, hình thoi là ngày lễ và ô vuông là khoản định kỳ. Chạm vào ngày để xem chi tiết. Danh sách bên dưới lịch có các nút Trước và Tiếp khi có hơn ba mục.
- Trong **Lịch sử giao dịch**, chọn kỳ đang xem, cả năm, toàn bộ lịch sử hoặc khoảng ngày. Có thể kết hợp với loại giao dịch, danh mục, quỹ và từ khóa không dấu. Phạm vi lịch sử được chọn ngay trong danh sách, độc lập với các biểu đồ tổng quan.
- Trong **Tổng quan thu chi → Theo tháng**, đặt hạn mức theo danh mục chi hoặc quỹ. Mỗi ngân sách hiển thị số đã chi, số còn lại và cảnh báo tại 80% và 100%.
- Thêm **Thu chi định kỳ** trong Tổng quan để đặt khoản lặp hằng tháng, mỗi 3 hoặc 6 tháng, hay hằng năm. Khoản đến hạn hiện trong Lịch. Chọn **Ghi sổ** trong ngày để thêm vào giao dịch. Mỗi kỳ chỉ ghi một lần, ngày 29–31 dùng ngày cuối tháng khi tháng đó ngắn hơn.
- Light/Dark Mode lưu cùng dữ liệu; responsive điện thoại/máy tính; dialog có focus trap và xác nhận bỏ bản nháp/xóa dữ liệu; tôn trọng reduced motion.
- Khởi tạo rỗng, **không tự chèn dữ liệu mẫu vào dữ liệu thật**.

## Lưu, sao lưu và khôi phục

Các thao tác thêm/sửa được xác nhận bằng nút **Thêm sự kiện / Lưu giao dịch / Lưu thay đổi**. Xóa có xác nhận. Ứng dụng ghi vào khóa **`nhip.personal.v1`** của localStorage. Nội dung đang gõ trong biểu mẫu là bản nháp. Ứng dụng cảnh báo khi đóng chi tiết ngày, đổi ngày hoặc rời trang với bản nháp chưa lưu.

- **Xuất dữ liệu** tải tệp `vanh-flow-backup-YYYY-MM-DD-HHmm.json`, chứa sự kiện, giao dịch, ngân sách, khoản định kỳ, cấu trúc phiên bản và mốc sao lưu. Tệp sao lưu cũ `nhip-backup-*.json` vẫn nhập được.
- **Hướng dẫn & riêng tư → Sao lưu mã hóa** tạo tệp `.vflow` được bảo vệ bằng mật khẩu. Trang dùng Web Crypto, AES-GCM và PBKDF2 ngay trên thiết bị. Dùng HTTPS hoặc localhost và lưu mật khẩu ở nơi an toàn. Bạn cần mật khẩu đã đặt để mở lại tệp.
- **Nhập dữ liệu** nhận cả `.json` và `.vflow`, kiểm tra toàn bộ nội dung trước khi ghi. Dữ liệu sao lưu tối đa 5 MB, 10.000 sự kiện và 5.000 giao dịch. Tệp mã hóa có thể lớn hơn do mã hóa biểu diễn bằng Base64.
- **Gộp:** thêm mục có ID mới, giữ nguyên mục hiện tại khi trùng ID. Nhập cùng một tệp nhiều lần không nhân đôi dữ liệu.
- **Thay thế:** khôi phục toàn bộ sự kiện, giao dịch, ngân sách và khoản định kỳ từ bản sao lưu sau bước xác nhận riêng. Giữ chế độ giao diện của thiết bị hiện tại.
- Nhập lỗi, dữ liệu không đúng phiên bản, tiền âm, ngày không tồn tại, giờ sai, ID trùng, văn bản quá dài hoặc dung lượng lưu trữ không đủ đều bị từ chối; không ghi dở dang từng mục.
- Nếu dữ liệu đã lưu hỏng: ứng dụng không ghi đè âm thầm, cho tải dữ liệu gốc và yêu cầu nhập bản sao lưu bằng chế độ thay thế.
- Nếu hết dung lượng hoặc bị chặn localStorage: hiển thị lỗi và giữ bản cũ. Form không bị xóa để bạn có thể thử lại.
- Kiểm tra dung lượng JSON đã định dạng trước khi ghi, chừa chỗ cho metadata để bản sao lưu do ứng dụng tạo luôn có thể nhập lại trong giới hạn 5 MB; bao gồm cả ghi chú tiếng Việt nhiều byte.
- Các tab cùng trình duyệt cập nhật qua sự kiện `storage`; kiểm tra bản đã đọc và xung đột chỉnh sửa để hạn chế ghi đè từ tab cũ. Không hỗ trợ cộng tác thời gian thực hoặc giao dịch nguyên tử giữa nhiều tab.
- Xuất JSON đọc lại bản lưu mới nhất, kể cả khi thông báo từ tab khác chưa tới. Nếu dữ liệu thay đổi trong khi đang xác nhận nhập thay thế, ứng dụng yêu cầu kiểm tra và xác nhận lại; chặn bấm nhập lặp trong lúc chờ.

Xóa dữ liệu trang web có thể làm mất bản lưu trên thiết bị. Tệp JSON thường và bản đang dùng trong localStorage lưu dưới dạng văn bản. Phần mềm độc hại, tiện ích có quyền trên trang, người truy cập được hồ sơ trình duyệt hoặc mã chạy cùng origin (giao thức, hostname và cổng) vẫn có thể đọc bản đang dùng. Dùng origin riêng cho Vanh Flow nếu các web cùng miền có mã từ nguồn khác.

Trang tự phục vụ script, CSS và font. Content Security Policy chặn script nội tuyến, cho phép biên dịch WebAssembly và giới hạn kết nối của mã web ở đường dẫn đồng bộ trên Workers và máy chủ thử nghiệm cục bộ. Khi chưa ghép nối, ứng dụng không tự gửi dữ liệu. Dùng HTTPS và để các tệp sao lưu, mã ghép nối bên ngoài thư mục công khai.

Chế độ trên thiết bị có thể tiếp tục lưu sau khi đã tải xong trang. Mở lại hoặc tải lại trang vẫn cần kết nối.

### Chuyển dữ liệu giữa điện thoại và máy tính

Xuất tệp mã hóa `.vflow` từ thiết bị vừa cập nhật, gửi tệp sang thiết bị kia qua thư mục riêng trên Drive hoặc iCloud, rồi chọn **Nhập dữ liệu** và nhập mật khẩu đã đặt. Chọn **Gộp** để nhận các mục mới và giữ bản đang có khi ID trùng. Nếu một thiết bị có bản đầy đủ mới nhất và bạn muốn mang theo cả chỉnh sửa và mục đã xóa, xuất một bản dự phòng từ thiết bị nhận trước khi chọn **Thay thế**. Quy trình này thực hiện theo từng lần xuất và nhập.

### Định dạng bản sao lưu phiên bản 1

```json
{
  "app": "nhip",
  "version": 1,
  "events": [
    {
      "id": "event-example",
      "date": "2026-11-16",
      "title": "Đọc sách",
      "time": "20:00",
      "color": "olive",
      "notes": "20 phút cho bản thân"
    }
  ],
  "transactions": [
    {
      "id": "transaction-example",
      "date": "2026-11-16",
      "type": "expense",
      "amount": 50000,
      "category": "food",
      "fund": "general",
      "note": "Cà phê sáng"
    }
  ],
  "budgets": [],
  "recurring": [],
  "settings": { "theme": "light" },
  "meta": { "lastBackupAt": null }
}
```

Giao dịch cũ thiếu trường `fund` hoặc thuộc quỹ Tiết kiệm hay Dự phòng được tính vào quỹ Cá nhân (`general`). Khi đọc dữ liệu cũ, Mua sắm, Hóa đơn và Giải trí được gộp vào Chi tiêu cá nhân, còn Việc làm thêm được gộp vào Lương, thưởng và làm thêm. Tiền là số nguyên VND dương, tối đa **999.999.999.999đ/mục**. Tổng tiền tối đa với 5.000 giao dịch vẫn nằm trong giới hạn số nguyên an toàn của JavaScript. Không hỗ trợ tiền lẻ/thập phân. Ghi chú/tiêu đề luôn hiển thị bằng `textContent`, không qua `innerHTML`. Dữ liệu nhập được đọc theo danh sách trường cho phép.

Khoản chuyển quỹ dùng `type: "transfer"` với `fund` gửi và `toFund` nhận. Bản sao lưu cũ có thể thiếu `budgets` và `recurring`; ứng dụng đọc chúng như danh sách rỗng.

## Âm lịch và độ chính xác

Phạm vi lịch, sự kiện và giao dịch được hỗ trợ: **01/01/2020–31/12/2050**. Lịch âm dùng ngày dân sự Việt Nam **UTC+7**; số ngày Hôm nay theo đồng hồ/múi giờ thiết bị. Không dùng `toISOString()` để suy ra ngày hiện tại của người dùng.

`assets/lunar-data.js` chứa **409 mốc đầu tháng âm** bao phủ rộng hơn phạm vi hỗ trợ. `assets/lunar.js` dùng tìm kiếm nhị phân để chuyển đổi ngày dương → âm và tra ngược âm → dương. Bảng nhỏ này được đóng gói sẵn, không cần tải thư viện hay API khi chạy.

Tái tạo bảng khi phát triển:

```sh
npm ci
npm run generate:lunar
npm test
```

Công cụ dùng `date-chinese@2.2.0` và `astronomia@4.3.0` (MIT) để tính ngày sóc, trung khí và đông chí. **Không dùng trực tiếp nhãn tháng do `fromGregorian()` trả về**: gán lại tháng từ hai tháng 11 chứa đông chí liên tiếp; chỉ chu kỳ 13 tháng mới có tháng nhuận, là tháng đầu không có trung khí. Điều này xử lý chính xác trường hợp đặc biệt **năm 2033** (nhuận tháng 11; tháng bắt đầu 23/09/2033 là tháng 9 thường, không phải tháng 8 nhuận).

Đã đối chiếu độc lập **toàn bộ 11.323 ngày** trong 2020–2050 với bảng lịch Việt Nam của Hồ Ngọc Đức; kết quả **0 sai lệch**. Bộ test lưu SHA-256 của chuỗi ngày tham chiếu và kiểm tra toàn bộ chiều đi/chiều về, không phân phối mã thư viện tham chiếu. SHA-256: `a82a4b10a0b7765e0c12ca0ca6a1c27b34968598e47ed544c89f6c7037fa6faa`.

Giao thừa là **ngày cuối cùng của tháng Chạp**: 29 nếu tháng thiếu, 30 nếu tháng đủ; sau đó đến Mùng 1–3. Ngày lễ âm chỉ áp dụng tháng thường, không nhân đôi vào tháng nhuận. Các ngày lễ hiển thị là ngày kỷ niệm, **không phải lịch nghỉ bù hoặc thông báo nghỉ lễ chính thức**.

## Kiểm thử

```sh
npm test
```

24 bài kiểm thử Node.js bao gồm lịch dương, toàn bộ 11.323 ngày âm lịch, các ngày lễ, tính tiền, kiểm tra/gộp/thay thế JSON, tìm kiếm, bộ lọc, chuyển quỹ, ngân sách và chu kỳ lặp.

Kiểm thử trình duyệt thực bằng Playwright CLI (cần Chrome và máy chủ `npm start` đang chạy):

```sh
npx --yes --package @playwright/cli playwright-cli -s=nhip open http://127.0.0.1:4173 --browser chrome
npx --yes --package @playwright/cli playwright-cli -s=nhip run-code --filename=tests/browser-smoke.js
npx --yes --package @playwright/cli playwright-cli -s=nhip run-code --filename=tests/browser-audit.js
npx --yes --package @playwright/cli playwright-cli -s=nhip run-code --filename=tests/browser-concurrency.js
npx --yes --package @playwright/cli playwright-cli -s=nhip run-code --filename=tests/browser-brand.js
npx --yes --package @playwright/cli playwright-cli -s=nhip run-code --filename=tests/browser-planning.js
npx --yes --package @playwright/cli playwright-cli -s=nhip run-code --filename=tests/browser-history.js
npx --yes --package @playwright/cli playwright-cli -s=nhip run-code --filename=tests/browser-privacy.js
npx --yes --package @playwright/cli playwright-cli -s=nhip run-code --filename=tests/browser-usability.js
```

Smoke test dùng browser context riêng, không xóa dữ liệu trình duyệt đang dùng. Ảnh kiểm tra ở `output/playwright/` (được gitignore). Bao gồm CRUD thật, tải/xuất/nhập JSON, ký tự XSS, bản nháp, lỗi quota, dữ liệu hỏng, dashboard rỗng, theme và kích thước màn hình 320/390/768/1440px.

`browser-planning.js` kiểm tra chuyển quỹ, cảnh báo hai ngưỡng ngân sách, ghi sổ khoản định kỳ qua lịch và chuyển tất cả dữ liệu mới giữa hai phiên trình duyệt bằng JSON.

`browser-privacy.js` kiểm tra việc giới hạn tệp công khai, CSP, font WOFF2 và sao lưu mã hóa giữa hai phiên Chrome. Mật khẩu sai và tệp bị sửa phải bị từ chối trước bước nhập.

### Rà soát hiệu năng và cảm ứng

`browser-audit.js` dùng Chrome ở chế độ giả lập cảm ứng, dữ liệu tối đa 10.000 sự kiện + 5.000 giao dịch, cả phân bố theo năm lẫn tập trung trong một ngày. CPU bị làm chậm 4 lần qua CDP. Kiểm tra phân trang, chỉnh sửa/lưu dữ liệu lớn, điều hướng lặp lại không tích lũy DOM, chiều ngang 320px, xoay ngang và viewport thấp 360px. Có thêm trường hợp xóa mục cuối trang, đổi ngày rỗng và tệp UTF-8 nhập được nhưng quá lớn khi xuất lại.

`browser-concurrency.js` kiểm tra xuất JSON khi thông báo storage bị trì hoãn, dữ liệu đổi trong lúc chờ xác nhận thay thế, bấm nhập liên tiếp, phân trang toàn bộ 5.000 giao dịch, lọc/tìm kiếm trả về trang đầu và tự lùi trang khi dữ liệu bị xóa ở tab khác. Dùng context riêng; đo 40 lần chuyển trang với CPU chậm 4 lần, kiểm tra DOM không tăng dần và không tràn ngang ở 390px.

Trong lần đo ngày 15/11/2026 trên máy phát triển, ngày tập trung toàn bộ dữ liệu mở từ khoảng 12,8 giây trước tối ưu xuống khoảng 0,1 giây sau tối ưu; số phần tử DOM giảm từ hơn 206.000 xuống khoảng 1.830. Thời gian đo gồm xử lý sự kiện và chờ hai animation frame, không tính hiệu ứng chuyển cảnh hoàn tất; đây không phải INP hay kết quả đo trên điện thoại thật. Kết quả thay đổi theo thiết bị, trình duyệt và tải hệ thống. Chưa kiểm thử trực tiếp Safari/iPhone hoặc Android thật, không cam kết mọi thiết bị đều không lag.

## Cấu trúc

```text
index.html                    Giao diện, icon SVG và các dialog
assets/styles.css             Tokens, light/dark và khung lịch
assets/components.css         Dashboard, biểu mẫu, dialog
assets/responsive.css         Breakpoints và reduced motion
assets/app.js                 Tương tác, localStorage, backup/restore
assets/core.js                Ngày, dữ liệu, tiền và validation thuần
assets/lunar.js                Chuyển đổi âm lịch, ngày lễ
assets/lunar-data.js           Mốc tháng âm lịch UTC+7 đóng gói sẵn
assets/charts.js               Biểu đồ SVG, không phụ thuộc CDN
assets/fonts/                 Plus Jakarta Sans + giấy phép OFL
scripts/serve.cjs              Máy chủ tĩnh chỉ dùng khi phát triển
scripts/generate-lunar.mjs     Công cụ tái tạo bảng lịch
tests/                        Kiểm thử domain + trình duyệt
.github/workflows/pages.yml   Kiểm thử và deploy Pages tùy chọn
```

## Nguồn và giấy phép tài nguyên

- [Plus Jakarta Sans — Google Fonts](https://github.com/google/fonts/tree/main/ofl/plusjakartasans): SIL Open Font License; giữ `assets/fonts/OFL.txt` khi phân phối font.
- [date-chinese](https://github.com/commenthol/date-chinese) và [astronomia](https://github.com/commenthol/astronomia): MIT, chỉ dùng trong công cụ phát triển. Không đóng gói mã các thư viện này vào website; bảng kết quả ngày được tạo sẵn.
- [Lịch Việt Nam — Hồ Ngọc Đức](https://www.xemamlich.uhm.vn/): nguồn ngày tham chiếu đối chiếu độc lập, không sao chép hoặc phân phối mã của thư viện này.
- [GitHub Pages — cấu hình nguồn xuất bản](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

Mã ứng dụng được viết riêng cho dự án này. Không thêm giấy phép phần mềm cho mã dự án khi chủ sở hữu chưa chọn giấy phép.
