import { useState } from 'react';

// "DEMO" pill at the top of the single-file demo, with what is real and what is recorded.
export default function DemoBanner() {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="demo-pill" onClick={() => setOpen(true)} aria-haspopup="dialog">DEMO · kayıtlı Çankaya verisiyle çalışır · <u>nasıl çalışır?</u></button>
    {open && <div className="demo-back" role="presentation" onClick={() => setOpen(false)}>
      <div className="demo-box" role="dialog" aria-modal="true" aria-label="Demo nasıl çalışır?" onClick={e => e.stopPropagation()}>
        <h2>Bu demo nasıl çalışır?</h2>
        <p>Tek dosya, internet olmadan açılır (yalnızca harita altlığı için internet gerekir). Sunucu yoktur: ekranlar, gerçek sunucudan <b>kaydedilmiş yanıtlarla</b> çalışır.</p>
        <h3>Gerçekten çalışanlar</h3>
        <ul>
          <li>Dört rol: Analist, Karar verici, Saha, Yönetici; giriş ve ekranlar.</li>
          <li>Para hesabı: yazdığın her değer için geri dönüş, "yeterli değer" cümleleri ve "5 yıl / 3 yıl" düğmesi tarayıcıda canlı hesaplanır.</li>
          <li>Plan kaydet, para değerlerini kaydet, onaya gönder, geri gönder, onayla, notlar, işaretler, saha kontrolü iste; saha çalışanı raporu, analist durumu.</li>
          <li>Tüm testleri çalıştır, dışa aktarma (GeoJSON, CSV, GPKG, PDF): plan başına kayıtlı sonuçlar.</li>
        </ul>
        <h3>Kayıtlı olanlar (sınırlı)</h3>
        <ul>
          <li>Yalnızca <b>Çankaya</b> ve iki hazır çalışma penceresi.</li>
          <li>Yer seç: 30 örnek kare; tıkladığın kare en yakın örnek kareye kayar. Önem ayarı için dört hazır ayar (Dengeli, Müşteri, Kurulum, Kazanç) kayıtlı; özel ayar en yakın hazır ayara kayar. Yarıçap 500 m / 1 km / 2 km (yalnızca Dengeli'de üçü), öneri sayısı 5.</li>
          <li>Plan kaydet: seçtiğin kareye en yakın hazır örnek plana bağlanır.</li>
        </ul>
        <p className="hint">Kayıtta olmayan bir istek için ekran "demoda kayıtlı değil" der; veri uydurulmaz. Sayfayı yenilersen yaptıkların sıfırlanır.</p>
        <button type="button" className="btn primary" onClick={() => setOpen(false)}>Tamam</button>
      </div>
    </div>}
  </>;
}
