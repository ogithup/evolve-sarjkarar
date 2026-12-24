import { useState } from 'react';
import { api } from '../api/client';
import HeroMap from '../components/HeroMap';
import { ErrorBox } from '../components/ui';
import { t } from '../i18n';
import { useApp } from '../store/app';

const ROLES = ['analist', 'karar', 'uzman', 'saha', 'yonetici'];

export default function Login() {
  const login = useApp(s => s.login);
  const [alias, setAlias] = useState('analist.ankara');
  const [role, setRole] = useState('analist');
  const [c1, setC1] = useState(false);
  const [c2, setC2] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const r = await api('/auth/login', { body: { pseudonym: alias, role, consent_read: c1, consent_store: c2 } });
      login(r.token, r.user.role, r.user.pseudonym);
      location.hash = role === 'saha' ? '#saha' : role === 'uzman' ? '#onem' : role === 'karar' ? '#guven' : '#ilce';
    } catch (x) { setErr(x); }
  };
  return (
    <main className="login">
      <HeroMap />
      <h1>{t('app.title')}</h1>
      <p className="hint">{t('app.subtitle')}</p>
      <form onSubmit={submit} className="card">
        <h2>{t('login.title')}</h2>
        <label htmlFor="alias">{t('login.pseudonym')}</label>
        <input id="alias" value={alias} onChange={e => setAlias(e.target.value)} autoComplete="off" required minLength={2} />
        <fieldset>
          <legend>{t('app.role')}</legend>
          {ROLES.map(r => (
            <label key={r} className="radio"><input type="radio" name="role" value={r} checked={role === r} onChange={() => setRole(r)} />
              <b>{t('roles.' + r)}</b> <span className="hint">{t('roleHint.' + r)}</span></label>
          ))}
        </fieldset>
        <label className="check"><input type="checkbox" checked={c1} onChange={e => setC1(e.target.checked)} /> {t('login.consentRead')}</label>
        <label className="check"><input type="checkbox" checked={c2} onChange={e => setC2(e.target.checked)} /> {t('login.consentStore')}</label>
        <p className="hint">{t('login.consentNote')}</p>
        <button className="btn primary" disabled={!c1} type="submit">{t('login.submit')}</button>
        <ErrorBox error={err} />
      </form>
    </main>
  );
}
