# CS2 Map Studio Lite — Phần Mềm Tự Thiết Kế Bản Đồ Counter-Strike 2 Dành Cho Mọi Người

> **Tự tay xây dựng bản đồ bắn súng CS2 của riêng bạn chỉ bằng thao tác kéo – thả chuột trực quan.**  
> **Chỉ gói gọn trong 1 file cài đặt tự động duy nhất (`CS2MapStudio_Setup.exe`) — Không cần biết lập trình, không cần gõ bất kỳ câu lệnh nào, không hiện cửa sổ màn hình đen, bấm đúp là dùng ngay!**

---

## Mục Lục Hướng Dẫn Nhanh

1. [Tải về & Cài đặt tự động chỉ với 1 cú nhấp chuột](#1-tải-về--cài-đặt-tự-động-chỉ-với-1-cú-nhấp-chuột)
2. [Làm quen giao diện làm việc (Nhìn 1 phút là hiểu ngay)](#2-làm-quen-giao-diện-làm-việc-nhìn-1-phút-là-hiểu-ngay)
3. [Cẩm nang tự làm 1 Map CS2 từ A đến Z cho người mới bắt đầu](#3-cẩm-năng-tự-làm-1-map-cs2-từ-a-đến-z-cho-người-mới-bắt-đầu)
   - [Bước 1: Chọn Map mẫu chơi được ngay hoặc tạo Map trắng](#bước-1-chọn-map-mẫu-chơi-được-ngay-hoặc-tạo-map-trắng)
   - [Bước 2: Vẽ sàn, tường, cầu thang, tạo phòng kín & đục cửa](#bước-2-vẽ-sàn-tường-cầu-thang-tạo-phòng-kín--đục-cửa)
   - [Bước 3: Mẹo canh kích thước chuẩn trong CS2 để không bị kẹt đầu](#bước-3-mẹo-canh-kích-thước-chuẩn-trong-cs2-để-không-bị-kẹt-đầu)
   - [Bước 4: Ốp vật liệu bề mặt (Gạch, bê tông, cát Dust2, kính, nước...)](#bước-4-ốp-vật-liệu-bề-mặt-gạch-bê-tông-cát-dust2-kính-nước)
   - [Bước 5: Đặt chỗ hồi sinh, khu đặt bom A/B, ánh sáng, súng & cửa tự mở](#bước-5-đặt-chỗ-hồi-sinh-khu-đặt-bom-ab-ánh-sáng-súng--cửa-tự-mở)
   - [Bước 6: Bấm F5 để phần mềm tự dò và chỉ tận nơi các lỗi trên Map](#bước-6-bấm-f5-để-phần-mềm-tự-dò-và-chỉ-tận-nơi-các-lỗi-trên-map)
   - [Bước 7: Tạo ảnh bản đồ nhỏ (Radar / Minimap) chỉ với 1 nút bấm](#bước-7-tạo-ảnh-bản-đồ-nhỏ-radar--minimap-chỉ-với-1-nút-bấm)
   - [Bước 8: Lưu bài làm, Xuất gói Addon & Đưa thẳng Map vào game CS2](#bước-8-lưu-bài-làm-xuất-gói-addon--đưa-thẳng-map-vào-game-cs2)
4. [Bảng tổng hợp Phím tắt tiện lợi](#4-bảng-tổng-hợp-phím-tắt-tiện-lợi)
5. [Câu hỏi thường gặp & Cách gỡ cài đặt sạch sẽ](#5-câu-hỏi-thường-gặp--cách-gỡ-cài-đặt-sạch-sẽ)

---

## 1. Tải về & Cài đặt tự động chỉ với 1 cú nhấp chuột

Bạn **không cần cài Python**, **không cần giải nén phức tạp**, cũng **không cần gõ bất kỳ dòng lệnh nào**:

1. Ngay tại trang GitHub này, bạn bấm chuột vào file **`CS2MapStudio_Setup.exe`** trong danh sách file ở phía trên.
2. Bấm vào nút **Download raw file** (biểu tượng mũi tên tải xuống ở góc bên phải) để tải file về máy tính Windows của bạn.
3. **Nhấp đúp chuột** mở file **`CS2MapStudio_Setup.exe`** vừa tải về:
   - Một khung cài đặt nhỏ gọn sẽ tự động chạy mượt mà từ `0%` đến `100%` trong vài giây (bạn không cần bấm Next hay chọn cấu hình phức tạp).
   - Phần mềm tự động tạo sẵn biểu tượng **CS2 Map Studio Lite** ở ngoài **Màn hình chính (Desktop)** và trong **Start Menu** của Windows.
   - Phần mềm tự động tìm sẵn thư mục cài game Counter-Strike 2 trên máy của bạn (nếu có).
   - Ngay khi chạy tới `100%`, cửa sổ thiết kế **CS2 Map Studio Lite** sẽ **tự động mở lên ngay trước mắt bạn**!

### Cách mở lại và quản lý phần mềm ở những lần dùng sau
- **Mở lại phần mềm**: Từ lần sau, bạn chỉ cần nhấp đúp vào biểu tượng **CS2 Map Studio Lite** ngoài màn hình **Desktop** (hoặc trong **Start Menu**).
- **Biểu tượng nhỏ ở góc phải dưới màn hình (Khay hệ thống / System Tray)**:
  Khi phần mềm đang hoạt động, ở góc dưới bên phải màn hình (gần đồng hồ Windows, bấm mũi tên `^` nếu bị ẩn) sẽ có biểu tượng khối hộp màu vàng-xanh của **CS2 Map Studio Lite**:
  - **Nhấp đúp chuột trái** vào biểu tượng nhỏ đó để bật lại cửa sổ làm map bất cứ lúc nào.
  - **Bấm chuột phải** vào biểu tượng nhỏ đó để mở menu nhanh gồm 4 mục:
    - **Mở CS2 Map Studio**: Đưa cửa sổ thiết kế lên màn hình.
    - **Mở thư mục xuất Map**: Mở ngay thư mục chứa các file bản đồ bạn đã xuất.
    - **Gỡ cài đặt**: Tự động dọn sạch phần mềm khỏi máy khi không còn nhu cầu dùng.
    - **Thoát**: Đóng hoàn toàn phần mềm.

---

## 2. Làm quen giao diện làm việc (Nhìn 1 phút là hiểu ngay)

Màn hình **CS2 Map Studio Lite** được chia làm **5 khu vực rõ ràng**, rất dễ làm quen:

### (1) Thanh nút bấm phía trên cùng
Nơi chứa các thao tác quản lý bản đồ quan trọng nhất:
- **Ô đặt tên Map**: Nơi bạn gõ tên bản đồ của mình (ví dụ: `de_khu_pho_viet`, `aim_san_thuong`).
- **New (Tạo mới)** · **Templates (Kho 5 Map mẫu)** · **Import (Mở file dự án cũ hoặc file `.vmf`)** · **Save JSON (Lưu dự án về máy)**.
- **Undo / Redo**: Quay lại bước vừa làm hoặc tiến tới nếu bạn lỡ tay kéo nhầm.
- **Hollow (Làm rỗng thành phòng)** và **CSG Carve (Đục lỗ xuyên tường)**: Hai nút "phép thuật" giúp dựng phòng và trổ cửa cực nhanh.
- **Grid (Độ chia ô lưới)**: Mặc định là `16`. Số càng to (`32`, `64`) thì kéo tường lớn càng nhanh và khít; số càng nhỏ (`4`, `8`) dùng để chỉnh các chi tiết nhỏ như bệ cửa sổ hay bậc thềm.
- **Layout (Bố cục màn hình)**: Chọn xem cùng lúc cả 4 khung nhìn hoặc phóng to riêng khung 3D / khung 2D cho rộng rãi.
- **Shading (Kiểu hiển thị 3D)**: Xem có đổ bóng ánh nắng thật (`Lit`), xem sáng đều rõ nét (`Unlit`), hoặc chỉ xem khung dây (`Wireframe`).
- **Validate (Kiểm lỗi)** · **Radar (Tạo ảnh bản đồ nhỏ)** · **Export (Xuất file)** · **Compile (Đưa vào game CS2)**.

### (2) Thanh công cụ vẽ dọc bên trái
Nơi bạn chọn "cây bút" muốn dùng trên bản vẽ:
- **Mũi tên Chọn (`Select`)**: Bấm chọn vật thể để kéo dời chỗ, co giãn to nhỏ hoặc xóa đi.
- **5 hình khối xây dựng**: **Khối hộp (`Block`)**, **Dốc nghiêng (`Wedge`)**, **Cầu thang (`Stairs`)**, **Cổng vòm (`Arch`)**, **Cột trụ tròn (`Cylinder`)**.
- **Đặt đối tượng game (`Entity`)**: Dùng để thả chỗ hồi sinh người chơi, bóng đèn, khu đặt bom, cánh cửa, khẩu súng... lên bản đồ.
- **Dao cắt mặt phẳng (`Clip`)**: Kẻ 1 đường thẳng cắt vát chéo một khối tường bất kỳ.
- **Thước đo (`Measure`)**: Kéo từ điểm A sang điểm B để đo chính xác khoảng cách dài bao nhiêu và cao gấp mấy lần nhân vật CS2.
- **3 chế độ tay cầm 3D**: Di chuyển vị trí (`Translate`), Xoay góc (`Rotate`), Kéo giãn kích thước (`Scale`).

### (3) 4 Khung nhìn trực quan ở chính giữa màn hình
Mặc định màn hình chia làm **4 ô cửa sổ đồng bộ tức thì với nhau** (bạn sửa ở ô nào thì 3 ô kia cập nhật ngay lập tức):
- **Ô 3D Perspective (Góc trên bên trái — Góc nhìn 3 chiều như trong game)**:
  - **Cách bay lượn tự do**: **Nhấn giữ Chuột phải** vào khung 3D rồi bấm các phím **`W` `A` `S` `D`** để bay tới, lùi, sang trái, sang phải (giống hệt lúc bạn làm khán giả bay tự do trong CS2!). Vẫn giữ chuột phải, bấm **`E`** để bay vọt lên cao, **`Q`** để hạ thấp xuống, và giữ thêm phím **`Shift`** nếu muốn bay thật nhanh qua toàn bản đồ.
  - **Kéo vật thể trực tiếp**: Bấm chuột trái chọn 1 bức tường hay thùng gỗ, bạn sẽ thấy 3 mũi tên màu **Đỏ – Xanh lá – Xanh dương** hiện ra; chỉ cần cầm mũi tên kéo đi là vật thể trượt theo đúng hướng đó.
- **3 Ô Bản vẽ kỹ thuật 2D trên giấy kẻ ô vuông**:
  - **Top (X / Y)**: Nhìn thẳng từ trên trời xuống đất (như bản vẽ mặt bằng xây nhà) — cực tiện để xếp đường đi, hành lang, vị trí phòng ốc.
  - **Front (X / Z)** và **Side (Y / Z)**: Nhìn ngang từ trước mặt và từ bên hông — cực tiện để canh chiều cao tầng lầu, độ cao cửa ra vào, bậc thang và đặt người chơi đứng vừa khít trên mặt sàn mà không bị lơ lửng trên không hay lún xuống đất.
  - **Cách kéo bản vẽ 2D**: Lăn **con lăn chuột** để phóng to / thu nhỏ; nhấn giữ **Chuột giữa** (hoặc giữ phím dài **`Space` + Chuột trái**) để kéo trượt tờ bản vẽ qua lại.

### (4) Bảng 5 thẻ chỉnh sửa chi tiết ở cột bên phải
- **Inspector (Thuộc tính chi tiết)**: Hiện chính xác tọa độ, chiều rộng – dài – cao, góc xoay, số bậc cầu thang, độ dày vòm, chỉnh vân gạch và kết nối sự kiện của vật thể bạn đang bấm chọn.
- **Entities (Kho 24 đối tượng trong game)**: Danh sách đầy đủ người chơi T/CT, khu đặt bom, vùng mua súng, đèn chiếu sáng, cửa mở, súng rơi... có ô tìm kiếm và lọc theo nhóm.
- **Materials (Kho 26 vật liệu bề mặt)**: Bảng mẫu hình ảnh trực quan của gạch, bê tông, gỗ, kim loại, cát, kính, nước... bấm vào mẫu nào là ốp ngay lên bức tường đang chọn.
- **World (Bầu trời & Ánh nắng)**: Chỉnh chế độ chơi của Map (Đặt bom, Wingman, Đấu súng Aim, Trượt Surf, Phòng thủ Zombie), chọn bầu trời, màu nắng mặt trời, góc chiếu bóng đổ và sương mù.
- **Outliner (Danh sách mọi thứ trong Map)**: Liệt kê gọn gàng toàn bộ khối tường và đối tượng đang có trên bản đồ kèm nút ẩn/hiện tạm thời và nút bấm phát bay thẳng camera tới vật thể đó.

### (5) Thanh trạng thái & Ngăn báo lỗi ở dưới cùng
Luôn cho bạn biết công cụ đang cầm, tọa độ con trỏ chuột hiện tại, tổng số khối tường/đối tượng trong Map, trạng thái nhận diện bộ công cụ CS2 trên máy, và ngăn xổ lên mỗi khi kiểm tra lỗi bản đồ.

---

## 3. Cẩm nang tự làm 1 Map CS2 từ A đến Z cho người mới bắt đầu

Nếu đây là lần đầu tiên bạn làm bản đồ game, chỉ cần làm lần lượt theo **8 bước cực dễ** dưới đây là chắc chắn tạo được một bản đồ chạy ngon lành:

### Bước 1: Chọn Map mẫu chơi được ngay hoặc tạo Map trắng
- Ngay khi vừa mở lên, phần mềm đã nạp sẵn cho bạn một bản đồ thi đấu đặt bom hoàn chỉnh để bạn bay thử và bấm xem cách bố trí.
- Bấm nút **Templates** trên thanh trên cùng để khám phá **5 bản đồ mẫu đa dạng phong cách**:
  1. **Đặt bom chiến thuật 5v5 (`de_competitive_5v5`)**: Đủ 3 làn đường (Mid cửa đôi, đường dài vào khu A, đường hầm vào khu B), chỗ xuất phát 2 phe, vùng mua súng và thùng nấp bắn chuẩn chỉnh.
  2. **Đặt bom nhanh 2v2 (`de_wingman_2v2`)**: Sân đấu nhỏ gọn xoay quanh 1 khu đặt bom duy nhất, có hành lang tầng trên và cầu thang leo lên chiếm góc cao.
  3. **Sân đấu súng đối xứng 1v1 (`aim_duel_1v1`)**: Hai bên đối diện nhau qua cầu và các thùng che nửa người để luyện phản xạ đấu tay đôi, có súng đặt sẵn dưới đất.
  4. **Đấu trường trượt dốc (`surf_ramp_arena`)**: Các máng nghiêng trượt Surf mượt mà nối từ bệ xuất phát tới đích, rớt xuống đáy tự động dịch chuyển về lại điểm đầu.
  5. **Pháo đài phòng thủ Zombie (`ze_holdout_bunker`)**: Cây cầu rút quân dẫn vào hầm cố thủ có cửa sắt hạng nặng tự động mở theo hẹn giờ.
- Nếu muốn tự xây từ tờ giấy trắng tinh: bấm nút **New** trên thanh trên cùng!

### Bước 2: Vẽ sàn, tường, cầu thang, tạo phòng kín & đục cửa
1. **Cách vẽ một bức tường hoặc tấm sàn**:
   - Bấm chọn công cụ **Khối hộp (`Block` — phím `B`)** ở thanh bên trái.
   - Đưa chuột sang ô bản vẽ 2D **Top (nhìn từ trên xuống)**, nhấn giữ chuột trái kéo thành một hình chữ nhật (bạn sẽ thấy con số kích thước hiện trực tiếp theo tay kéo) rồi thả chuột ra — lập tức khối hộp xuất hiện trong cả khung 3D!
   - Bấm chuyển về công cụ **Chọn (`Select` — phím `V`)**, bạn có thể cầm 8 chấm vuông quanh viền khối hộp ở khung **Top** để chỉnh rộng/dài, và sang khung **Front** hoặc **Side** kéo viền trên/dưới để nâng khối đó thành bức tường cao hay hạ mỏng xuống làm tấm sàn nhà.
2. **Cách dựng cầu thang, dốc nghiêng, cổng vòm, cột tròn**:
   - Chọn công cụ **Cầu thang (`Stairs`)**, **Dốc (`Wedge`)**, **Vòm (`Arch`)** hoặc **Cột trụ (`Cylinder`)** ở cột bên trái rồi kéo chuột trên khung 2D y hệt như vẽ khối hộp.
   - Muốn cầu thang nhiều bậc hơn hay vòm dày hơn? Hãy chọn khối đó rồi nhìn sang thẻ **Inspector** bên phải: gõ đổi số bậc (`Steps`), số cạnh tròn (`Sides`) hoặc độ dày (`Thickness`) là hình dạng tự biến đổi ngay!
3. **Mẹo 1 chạm tạo cả căn phòng kín (`Hollow` — Làm rỗng)**:
   - Thay vì phải tự ghép từng tấm sàn, tấm trần và 4 bức tường xung quanh, bạn chỉ cần vẽ **1 khối hộp thật to** bằng kích thước cả căn phòng.
   - Chọn khối hộp đó rồi bấm nút **Hollow** trên thanh trên cùng (hoặc bấm phím **`H`**): chỉ trong chớp mắt, phần mềm tự tách khối hộp đặc thành **6 tấm vách rời nhau** (1 sàn + 1 trần + 4 bức tường bao kín xung quanh), bên trong rỗng thoáng để bạn đi lại!
4. **Mẹo đục cửa đi hoặc cửa sổ xuyên qua tường (`CSG Carve` — Đục khối)**:
   - Giả sử bạn đã có một bức tường kín và muốn mở một lối cửa đi qua ở chính giữa.
   - Hãy vẽ thêm một khối hộp mới có kích thước bằng khung cửa, đặt cho nó **đâm xuyên hẳn qua bức tường** nơi bạn muốn mở lối đi.
   - Giữ chọn khối hộp "khuôn đục" đó rồi bấm nút **CSG Carve** trên thanh trên cùng: bức tường lập tức được khoét thủng một ô cửa vuông vức cực đẹp! (Sau khi đục xong bạn có thể bấm phím `Delete` xóa khối khuôn đục đi).
5. **Mẹo cắt vát góc tường (`Clip` — Dao cắt mặt phẳng)**:
   - Chọn khối tường muốn vát góc, bấm công cụ **Clip (phím `X`)**, rồi chấm kéo 1 đường thẳng cắt ngang qua khối tường trên khung 2D để chẻ vát theo đúng góc nghiêng bạn muốn.

### Bước 3: Mẹo canh kích thước chuẩn trong CS2 để không bị kẹt đầu
Trong Counter-Strike 2, mọi khoảng cách đều đo bằng đơn vị chuẩn của game. Chỉ cần nhớ vài con số "tỷ lệ vàng" này là bản đồ của bạn sẽ vừa vặn như map chính thức của Valve:

| Chi tiết trong game | Kích thước chuẩn khuyên dùng | Giải thích dễ nhớ |
|---|---|---|
| **Chiều cao 1 người chơi CS2** | Cao **`72`** · Rộng **`32 × 32`** | Khi ngồi thấp xuống thì nhân vật còn cao **`54`**. |
| **Độ cao nhảy của người chơi** | Nhảy thường ~**`54`** · Nhảy co chân (Crouch-jump) ~**`64`** | Thùng cao `48` hoặc `56` thì người chơi nhảy lên dễ dàng; tường cao từ `72` trở lên thì không thể tự nhảy qua. |
| **Khung cửa ra vào** | Rộng **`64 – 96`** (cửa đôi **`128`**) · Cao **`112 – 128`** | Giúp người chơi chạy qua thoải mái, không bao giờ có cảm giác cụng đầu hay kẹt vai. |
| **Chiều cao trần phòng** | Từ **`160`** đến **`256`** | Phòng thấp hơn `128` sẽ rất bí và khó ném lựu đạn. |
| **Độ dày bức tường & sàn nhà** | Tường dày **`16` hoặc `32`** · Sàn dày **`16` hoặc `32`** | Vừa khít với ô lưới mặc định `16`, ghép các phòng cực kỳ chuẩn xác. |
| **Thùng che đạn (Cover)** | Ngang ngực bắn qua đầu: cao **`48 – 56`** · Che kín đầu: cao **`64 – 72`** | Tạo các góc đấu súng chiến thuật cân bằng cho hai phe. |

> **Mẹo nhỏ**: Bất cứ lúc nào chưa chắc hành lang rộng bao nhiêu là vừa, bạn hãy bấm công cụ **Thước đo (`Measure` — phím `M`)** rồi kéo ngang qua hành lang trên khung 2D; thước sẽ báo luôn khoảng cách đó dài bằng bao nhiêu lần chiều cao nhân vật!

### Bước 4: Ốp vật liệu bề mặt (Gạch, bê tông, cát Dust2, kính, nước...)
1. Dùng công cụ **Chọn (`V`)** bấm vào một bức tường hoặc mặt sàn (giữ thêm phím **`Shift` + Bấm chuột** nếu muốn chọn nhiều bức tường cùng lúc).
2. Mở thẻ **Materials** ở cột bên phải: bạn sẽ thấy **26 loại bề mặt** được chia sẵn theo từng nhóm rất dễ tìm:
   - **Lưới đo kỹ thuật (`Dev`)**: Các ô vuông cam, xám, xanh dương kinh điển dùng khi đang phác thảo bố cục đường đi.
   - **Bê tông, Gạch & Tường vữa (`Concrete` / `Brick`)**: Sàn bê tông, tường hầm quân sự, tường gạch đỏ, tường sơn kem.
   - **Kim loại & Gỗ (`Metal` / `Wood`)**: Thùng gỗ đóng kiện, sàn ván gỗ, hòm sắt xanh quân đội, sàn lưới thép, viền kim loại tối.
   - **Thiên nhiên & Đường phố (`Nature`)**: Cát vàng và gạch đá cát phong cách Dust2, đường nhựa đen, đá cuội cổ, thảm cỏ công viên, gạch men trắng.
   - **Bề mặt đặc biệt (`Special`)**: **Kính xanh trong suốt** nhìn xuyên qua được, **Mặt nước kênh đào**, biển ký hiệu **Khu A / Khu B**, cùng các vật liệu công cụ chuyên dụng (**Tường tàng hình chặn người chơi `CLIP`**, **Khối kích hoạt sự kiện `TRIGGER`**, **Bầu trời `SKY`**).
3. Chỉ cần **bấm chuột trái vào ô hình mẫu** bạn thích là toàn bộ các khối đang chọn được khoác ngay lớp áo mới!
4. Nếu muốn vân gạch to hơn, nhỏ hơn hoặc xoay nghiêng: mở sang thẻ **Inspector** bên phải, kéo chỉnh các ô **UV (`Scale U/V`, `Offset U/V`, `Rot`)** hoặc bấm nút **Fit UV** để họa tiết tự căn vừa khít mặt tường.

### Bước 5: Đặt chỗ hồi sinh, khu đặt bom A/B, ánh sáng, súng & cửa tự mở
Một bản đồ muốn vào bắn được trong CS2 cần có chỗ cho người chơi xuất hiện và ánh sáng chiếu rọi:

1. **Cách đặt người chơi xuất phát (Phe Cướp T & Phe Cảnh sát CT)**:
   - Mở thẻ **Entities** ở cột bên phải -> chọn **`info_player_terrorist`** (chỗ hồi sinh phe Cướp màu vàng) hoặc **`info_player_counterterrorist`** (chỗ hồi sinh phe Cảnh sát màu xanh).
   - Bấm công cụ **Đặt đối tượng (`Entity` — phím `E`)** ở thanh bên trái rồi chấm chuột lên khu đất xuất phát của từng phe trên khung 2D **Top**.
   - **Lưu ý cực quan trọng**: Sau khi đặt xong, hãy nhìn sang khung mặt cắt ngang **Front** hoặc **Side** để chắc chắn hình khung người chơi đứng **cao hơn mặt sàn một chút** (không bị chìm chân xuống lòng sàn bê tông hay dính sát vào tường, nếu không vào game sẽ bị kẹt không hồi sinh được!).
   - **Mẹo siêu nhanh**: Trong thẻ **Entities** có sẵn nút **Tự động tạo đội hình hồi sinh 5v5 (`Auto-Generate 5v5 Spawns`)** — bấm 1 cái là có đủ 5 chỗ đứng chuẩn cho phe T và 5 chỗ đứng chuẩn cho phe CT!
2. **Cách tạo Khu đặt bom A/B và Vùng mua súng đầu trận**:
   - Để tạo vùng đặt bom hoặc vùng mua đồ, cách trực quan nhất là bạn vẽ 1 khối hộp phủ trùm lên khu đất đặt bom (cao khoảng `96–128` tính từ mặt sàn), chọn khối hộp đó, rồi ở thẻ **Inspector** bấm nút chuyển nhanh **Convert to Bombsite** (biến thành khu đặt bom), hoặc đặt thực thể **`func_bomb_target`** / **`func_buyzone`** từ thẻ **Entities** và kéo kích thước phủ kín khu vực mong muốn.
3. **Cách chỉnh Ánh nắng mặt trời & lắp bóng đèn trong phòng tối**:
   - **Ánh sáng toàn bản đồ ngoài trời**: Mở thẻ **World** bên phải để chọn kiểu bầu trời, màu ánh nắng bình minh/trưa/hoàng hôn, độ mạnh của nắng và góc chiếu xiên tạo bóng đổ đẹp mắt (kết hợp đặt 1 thực thể **`light_environment`** trên bản đồ).
   - **Chiếu sáng trong nhà / hầm kín**: Chọn **`light_omni2`** trong thẻ **Entities** rồi đặt lên gần trần các căn phòng kín hoặc hành lang tối — khung 3D sẽ tính toán và tỏa sáng lung linh quanh bóng đèn ngay lập tức!
4. **Cách đặt Súng trên sàn, Cửa mở, Thang leo & Hộp dịch chuyển**:
   - Trong thẻ **Entities** còn có sẵn súng (`AK-47`, `M4A1-S`, `AWP`, `Desert Eagle`...), con tin & vùng giải cứu, cửa trượt (`func_door`), nút bấm (`func_button`), vùng cảm biến (`trigger_multiple`), vùng dịch chuyển tức thì (`trigger_teleport` + đích đến `info_teleport_destination`), và vùng bẫy mất máu (`trigger_hurt`).
5. **Cách nối sự kiện tự động cực dễ (Ví dụ: Người chơi bước lại gần thì Cửa tự mở)**:
   - Bước A: Đặt một cánh cửa (`func_door`), bấm chọn nó rồi qua thẻ **Inspector** đặt tên (`Name`) cho nó là `cua_chinh`.
   - Bước B: Đặt một vùng cảm biến trong suốt (`trigger_multiple`) ngay trước thềm cửa.
   - Bước C: Chọn vùng cảm biến đó, kéo xuống mục **Entity I/O Connections** ở thẻ **Inspector** và bấm **`+ Add Output`**:
     - Ô sự kiện (`Output`): chọn **`OnStartTouch`** (khi có người chạm chân vào).
     - Ô đích đến (`Target`): chọn **`cua_chinh`** từ danh sách xổ xuống.
     - Ô hành động (`Input`): gõ/chọn **`Open`** (mở cửa).
   - Vậy là xong! Khi vào game, cứ hễ người chơi chạy tới trước cửa là cánh cửa tự động trượt mở!

### Bước 6: Bấm F5 để phần mềm tự dò và chỉ tận nơi các lỗi trên Map
Trước khi xuất bản đồ, bạn hãy bấm nút **Validate** trên thanh trên cùng (hoặc nhấn phím **`F5`**):
- Ngăn kiểm tra ở cạnh dưới màn hình sẽ mở ra và tự động rà soát toàn diện:
  - Đã có đủ chỗ hồi sinh cho cả 2 phe T và CT chưa?
  - Có chỗ hồi sinh nào vô tình bị lún vào sàn hay kẹt dính vào tường không?
  - Bản đồ đặt bom đã có khu đặt bom và vùng mua súng chưa?
  - Bản đồ đã có nguồn sáng chưa? Có mối nối sự kiện cửa/nút bấm nào gõ sai tên đích không?
- **Tính năng cực hay**: Nếu có bất kỳ dòng báo lỗi đỏ hay cảnh báo vàng nào, bạn chỉ cần **bấm chuột trái thẳng vào dòng thông báo đó** — lập tức cả 4 khung nhìn sẽ tự động bay tới và khoanh sáng đúng vật thể đang bị lỗi để bạn kéo chỉnh lại chỉ trong vài giây! Khi bảng báo **Hợp lệ (0 lỗi)** là bản đồ của bạn đã sẵn sàng 100%.

### Bước 7: Tạo ảnh bản đồ nhỏ (Radar / Minimap) chỉ với 1 nút bấm
Trong CS2, góc trên bên trái màn hình luôn có một vòng tròn bản đồ nhỏ (Radar) để đồng đội nhìn vị trí nhau. Bình thường làm ảnh này thủ công rất mất công căn chỉnh tọa độ, nhưng với **CS2 Map Studio Lite**:
1. Bạn chỉ cần bấm nút **Radar** trên thanh công cụ phía trên cùng.
2. Phần mềm sẽ tự động chụp góc nhìn từ trên cao của toàn bộ bản đồ, tự phân màu độ cao sàn/tường sắc nét, tô rõ vùng đặt bom A/B màu vàng – đỏ, đánh dấu vị trí xuất phát hai đội và **tự tính sẵn bộ số căn khớp tọa độ chính xác tuyệt đối**.
3. Bạn có thể xem trước ngay trên màn hình và bấm tải ảnh Radar (`.png`) cùng file cấu hình tọa độ (`.txt`) về máy (hoặc xuất trọn gói ở Bước 8 là có sẵn luôn!).

### Bước 8: Lưu bài làm, Xuất gói Addon & Đưa thẳng Map vào game CS2
- **Lưu dự án để hôm sau làm tiếp**: Bấm nút **Save JSON** trên thanh trên cùng để tải file dự án (`.cs2map.json`) cất vào máy tính. Ngoài ra phần mềm cũng tự lưu nháp liên tục để bạn không sợ mất bài khi lỡ đóng cửa sổ. Khi cần mở lại, chỉ cần bấm nút **Import** rồi chọn file dự án đó.
- **Xuất trọn gói chuẩn CS2 chỉ bằng 1 nút (`Export`)**:
  Bấm nút **Export** trên thanh trên cùng, bạn có thể tải về mọi định dạng cần thiết:
  - **Gói đầy đủ `CS2 Workshop Addon (.zip)` (Khuyên dùng nhất)**: Trong 1 file nén `.zip` duy nhất đã đóng gói sẵn đúng toàn bộ cấu trúc thư mục của Counter-Strike 2 gồm file bản đồ gốc Source 2 (`.vmap`), bản đồ Hammer (`.vmf`), mô hình 3D (`.obj`, `.gltf`), ảnh Radar tự căn tọa độ (`_radar.png` + `.txt`) và cấu hình phòng tập ném bom (`_practice.cfg`). Bạn chỉ cần giải nén vào thư mục gốc `Counter-Strike Global Offensive` trên Steam là mọi file nằm đúng vị trí!
  - Ngoài ra bạn cũng có thể tải lẻ từng định dạng **`.vmap`** (để mở tinh chỉnh thêm trong Source 2 Hammer của Valve), **`.vmf`**, hoặc mô hình 3D **`.obj` / `.gltf`** (để mở trong phần mềm 3D như Blender).
- **Biên dịch và chạy thử trực tiếp vào Counter-Strike 2 (`Compile` — Phím `F9`)**:
  - Nếu trên máy tính của bạn đã cài đặt Counter-Strike 2 và bật **Counter-Strike 2 Workshop Tools** trong Steam (mục DLC miễn phí của CS2), bạn chỉ cần bấm nút **Compile (phím `F9`)** trên thanh trên cùng.
  - Hộp thoại sẽ hiển thị rõ đường dẫn game CS2 mà phần mềm tự tìm thấy trên máy bạn. Bạn chỉ việc bấm nút **Biên dịch (`Run Live Compile`)** hoặc **Biên dịch & Mở CS2 (`Compile + Launch CS2`)** ngay trên hộp thoại để phần mềm tự động chuyển bản đồ vào game và mở CS2 chạy thử!

---

## 4. Bảng tổng hợp Phím tắt tiện lợi

> *Mẹo: Khi bạn đang gõ chữ vào các ô đặt tên hay ô nhập số, các phím tắt bên dưới sẽ tự tạm nghỉ để bạn gõ chữ bình thường.*

| Phím trên bàn phím / Chuột | Chức năng thực hiện |
|---|---|
| **Giữ Chuột phải + `W` `A` `S` `D`** | Bay tới / lùi / trái / phải trong khung nhìn 3D |
| **Giữ Chuột phải + `E` hoặc `Q`** | Bay thẳng lên cao / hạ thấp xuống trong khung nhìn 3D |
| **Giữ thêm `Shift` khi đang bay 3D** | Tăng tốc bay nhanh qua các khu vực rộng |
| **Giữ Chuột giữa** (hoặc **`Space` + Chuột trái**) | Kéo trượt tờ bản vẽ 2D (hoặc xoay/kéo góc nhìn 3D) |
| **Con lăn chuột** | Phóng to / Thu nhỏ ngay tại vị trí con trỏ chuột |
| **`V`** hoặc **`S`** | Chuyển sang công cụ **Chọn & Di chuyển vật thể** |
| **`B`** | Chuyển sang công cụ vẽ **Khối hộp (Sàn / Tường)** |
| **`W`** *(khi không giữ chuột phải)* | Chuyển sang công cụ vẽ **Khối dốc nghiêng** |
| **`E`** | Chuyển sang công cụ **Đặt đối tượng game (Người chơi, Đèn, Cửa...)** |
| **`X`** | Chuyển sang công cụ **Dao cắt vát mặt phẳng (Clip)** |
| **`M`** | Chuyển sang công cụ **Thước đo khoảng cách & chiều cao** |
| **`H`** | **Làm rỗng khối hộp** đang chọn thành cả căn phòng kín 6 vách |
| **`[`** và **`]`** | Giảm nhỏ / Tăng to kích thước ô lưới bắt dính (`1` đến `128`) |
| **`1` · `2` · `3` · `4`** | Chuyển nhanh chế độ xem: `4 khung` / `Chỉ 3D` / `Chỉ Top` / `Chỉ Front` |
| **`F`** | Đưa toàn bộ camera tập trung ngay vào vật thể đang chọn |
| **`Shift` + Nhấp chuột trái** | Chọn cùng lúc nhiều bức tường / nhiều đối tượng |
| **`Ctrl + Z`** / **`Ctrl + Y`** | Hoàn tác bước vừa làm / Làm lại (lưu tới 60 bước) |
| **`Ctrl + D`** | Nhân bản nhanh vật thể đang chọn sang bên cạnh |
| **`Ctrl + C`** / **`Ctrl + V`** | Sao chép / Dán vật thể đang chọn |
| **`Ctrl + G`** | Gom nhóm các vật thể đang chọn lại với nhau |
| **`Delete`** hoặc **`Backspace`** | Xóa vật thể đang chọn khỏi bản đồ |
| **`F5`** | Chạy **Trình kiểm tra lỗi bản đồ tự động (Validate)** |
| **`F9`** | Mở bảng **Biên dịch bản đồ vào game CS2 (Compile)** |

---

## 5. Câu hỏi thường gặp & Cách gỡ cài đặt sạch sẽ

### Hỏi: Máy tính của tôi không có mạng Internet hoặc chưa cài game CS2 thì có mở phần mềm vẽ Map được không?
- **Trả lời**: **Hoàn toàn được 100%!** Phần mềm hoạt động độc lập hoàn toàn không cần mạng Internet. Bạn vẫn thiết kế 3D/2D, ốp đủ 26 vật liệu, đặt đủ 24 đối tượng, kiểm lỗi, tạo ảnh Radar và xuất mọi định dạng file (`.zip`, `.vmap`, `.vmf`, `.obj`, `.gltf`, `.cs2map.json`) bình thường trên bất kỳ máy tính Windows nào.

### Hỏi: Lần đầu mở `CS2MapStudio_Setup.exe`, nếu Windows SmartScreen hiện bảng màu xanh hỏi xác nhận thì làm sao?
- **Trả lời**: Vì đây là bộ cài đặt độc lập miễn phí chưa gắn chứng chỉ thương mại của Microsoft Store, bạn chỉ cần bấm vào dòng chữ **More info (Thông tin thêm)** rồi bấm nút **Run anyway (Vẫn chạy)** là trình cài đặt tự động hoàn tất ngay trong vài giây.

### Hỏi: Muốn bật **Counter-Strike 2 Workshop Tools** trên Steam để vào game chạy thử file `.vmap` thì bật ở đâu?
- **Trả lời**: Mở **Steam** -> bấm chuột phải vào **Counter-Strike 2** trong thư viện game -> chọn **Properties (Thuộc tính)** -> chọn mục **DLC** ở cột trái -> tích chọn ô **Counter-Strike 2 Workshop Tools** để Steam tự tải bộ công cụ làm map chính thức của Valve.

### Hỏi: Khi không dùng nữa, tôi muốn gỡ cài đặt phần mềm khỏi máy tính thì làm thế nào?
- **Trả lời**: Rất đơn giản và sạch sẽ 100%, bạn có thể làm theo 1 trong 2 cách quen thuộc trên Windows:
  - **Cách 1**: Bấm chuột phải vào biểu tượng nhỏ **CS2 Map Studio Lite** ở góc dưới bên phải màn hình (gần đồng hồ) -> bấm chọn **Gỡ cài đặt** -> bấm **Yes** xác nhận.
  - **Cách 2**: Mở phần **Settings (Cài đặt)** của Windows -> vào **Apps (Ứng dụng) → Installed apps (Ứng dụng đã cài đặt)** -> tìm **CS2 Map Studio Lite** và bấm **Uninstall (Gỡ cài đặt)**. Toàn bộ biểu tượng Desktop, Start Menu và thư mục cài đặt sẽ được dọn sạch hoàn toàn.
