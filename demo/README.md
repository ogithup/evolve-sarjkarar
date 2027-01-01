# ŞarjKarar tek dosyalık demo

`sarjkarar-demo.html` tek başına çalışır: sunucu, Docker, Python, veritabanı gerekmez. Dosyayı Chrome / Edge / Firefox ile çift tıklayıp açmak yeterli (internet olmadan da açılır; yalnızca harita altlığı internet ister, yoksa düz zemin gösterilir). Sağ üstteki **DEMO** rozeti demoda olduğunuzu belirtir.

`sarjkarar-canli-demo-ankara-v9.html` eski, tek sayfalık ilk demodur; olduğu gibi bırakıldı.

## Ne gerçek, ne kayıttan

| Parça | Demoda nasıl çalışır |
|---|---|
| Arayüz (bütün ekranlar) | Gerçek uygulama kodu, aynı React arayüzü |
| Para paneli (geri dönüş, 5 yıl / 3 yıl doldurma, eşikler, seçim) | Tarayıcıda canlı hesaplanır (`web/src/demo/finance.ts`, sunucudaki `finance.py` ile birebir; test: `demofinance.test.ts`) |
| Izgara, katmanlar, Yer seç önerileri, plan, Güven testleri, dışa aktarma | Gerçek sunucudan **kaydedilmiş** yanıtlar (Çankaya, 2 pencere) |
| Giriş, plan kaydı, para kaydı, gönder / geri çevir / onayla, notlar, işaretler, saha isteği / kontrolü / raporu | Bellekte taklit edilir; sayfayı yenileyince sıfırlanır |

## Sınırlar

- Yalnızca **Çankaya** ve kayıtlı 2 pencere var; diğer ilçeler listede gösterilmez.
- Yer seç için 30 örnek hücre × 4 hazır grup (Dengeli, Müşteri, Kurulum, Kazanç) × yarıçap kaydedildi; başka bir hücre / yarıçap seçilirse en yakın kayıtlı yanıta oturur ve ekranda bildirim çıkar. Kayıtta olmayan şey uydurulmaz; "demoda kayıtlı değil" denir.
- Plan kaydı, aynı pencere ve gruptaki en yakın **hazır 22 plandan** birini açar.
- Hücre kartındaki ek bilgiler (mahalle nüfusu, KGM sayımı vb.) yalnızca kayıtlı hücreler için vardır; diğerlerinde en yakın kayıtlı hücrenin bilgisi gelir ya da boş kalır.

## Yeniden üretmek

Ön koşul: `docker compose up -d` ile gerçek yığın çalışıyor (web 5173, api 8002) ve `cd web && npm ci`.

```bash
cd web
node tools/record-demo.mjs    # gerçek sunucudan yanıtları kaydeder -> web/demo/recorded.json (git'te yok)
node tools/pack-demo.mjs      # tekrarları ayıklar, sıkıştırır   -> web/demo/demo-data.json.gz
node tools/build-demo.mjs     # vite build --mode demo + veriyi gömer -> demo/sarjkarar-demo.html
node tests/e2e/demo.mjs ../demo/sarjkarar-demo.html e2e-out-demo   # dosyayı ağsız açıp bütün akışı dener
```

`record-demo.mjs` ortam değişkenleri: `API`, `WEB`, `WINDOWS` (varsayılan `0,1`). Normal uygulama derlemesi (`npm run build`) demo kodunu içermez; demo yalnızca `VITE_DEMO=1` (`web/.env.demo`) ile derlenir.
