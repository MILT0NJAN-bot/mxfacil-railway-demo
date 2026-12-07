import { useState, useId } from "react";
import { http }          from "../utils/api";
import { startGoogle, exchangeGoogle } from '../utils/google-auth';
import { toast }         from "../utils/toast";
import AuthCarousel      from "../components/auth/AuthCarousel";
import Icon              from "../components/ui/Icon";
import "./AuthPage.css";

/* ── Design tokens ── */
const G900 = "#173404";
const G800 = "#27500A";
const G700 = "#2d5a0f";
const G400 = "#639922";
const G100 = "#C0DD97";
const G50  = "#EAF3DE";
const SAND_D = "#ece8e0";
const TEXT  = "#1a1a18";
const MUTED = "#6b6b63";
const BORDER = "#d9d4c8";

const Spin = () => (
  <div style={{
    width: 18, height: 18,
    border: "2px solid rgba(255,255,255,.3)",
    borderTop: "2px solid #fff",
    borderRadius: "50%",
    animation: "spin 0.7s linear infinite",
  }} />
);

const Field = ({ label, hint, icon, type = "text", value, onChange, onKeyDown, placeholder, extra = {}, right = null }) => {
  const id = useId();
  return (
  <div style={{ marginBottom: 14 }}>
    <label htmlFor={id} style={{ display: "block", fontSize: "0.78rem", fontWeight: 500, color: MUTED, marginBottom: 6, letterSpacing: "0.02em" }}>
      {label}
    </label>
    <div style={{ position: "relative" }}>
      <Icon name={icon} size={16} style={{
        position: "absolute", left: 14, top: "50%", transform: "translateY(-50%)",
        color: BORDER, pointerEvents: "none", zIndex: 1, transition: "color .2s",
      }} />
      <input
        id={id} aria-describedby={hint ? `${id}-hint` : undefined} type={type}
        value={value}
        onChange={onChange}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        style={{
          width: "100%", height: 48,
          background: "#fff", border: `1.5px solid ${BORDER}`,
          borderRadius: 10, padding: "0 14px 0 42px",
          fontSize: "0.9rem", color: TEXT,
          outline: "none", transition: "border-color .2s, box-shadow .2s",
          ...extra,
        }}
        onFocus={(e) => { e.target.style.borderColor = G400; e.target.style.boxShadow = "0 0 0 3px rgba(99,153,34,.12)"; }}
        onBlur={(e)  => { e.target.style.borderColor = BORDER; e.target.style.boxShadow = "none"; }}
      />
      {right}
    </div>
    {hint && <p id={`${id}-hint`} style={{ fontSize: "0.72rem", color: MUTED, marginTop: 4 }}>{hint}</p>}
  </div>
);

};

/* ─────────────────────────────────────────── */
const AuthPage = ({ onLogin, onBack }) => {
  const params = new URLSearchParams(window.location.search);
  const registrationRole = params.get("registro");
  const isRegistration = registrationRole === "cliente" || registrationRole === "vendedor";
  const [mode,    setMode]    = useState(isRegistration ? "register" : "login");
  const [form,    setForm]    = useState({
    nombre: "", email: "", password: "", telefono: "", rol: isRegistration ? registrationRole : "cliente", rfc: "",
  });
  const [loading, setLoading] = useState(false);
  const [showPwd, setShowPwd] = useState(false);

  // MFA: cuando el servidor pide el código TOTP
  const [mfaPending, setMfaPending] = useState(()=>params.has('google_mfa') && sessionStorage.getItem('google_code') ? {google:true} : null);
  const oauthError = params.get('oauth_error');
  const [totpCode,   setTotpCode]   = useState("");

  const set = (k) => (e) => setForm((p) => ({ ...p, [k]: e.target.value }));

  /* ── Login / Registro ── */
  const submit = async () => {
    setLoading(true);
    try {
      if (mode === "login") {
        const data = await http("/auth/login", {
          method: "POST",
          body: JSON.stringify({ email: form.email, password: form.password }),
        });
        localStorage.setItem("token", data.token);
        localStorage.setItem("user", JSON.stringify(data.user));
        toast("¡Bienvenido de vuelta!");
        onLogin(data.user, data.token);
      } else {
        const body = { nombre: form.nombre, email: form.email, password: form.password, rol: form.rol };
        if (form.telefono) body.telefono = form.telefono;
        if (form.rol === "vendedor" && form.rfc) body.rfc = form.rfc;
        const data = await http("/auth/register", { method: "POST", body: JSON.stringify(body) });
        localStorage.setItem("token", data.token);
        localStorage.setItem("user", JSON.stringify(data.user));
        toast("¡Cuenta creada!");
        onLogin(data.user, data.token);
      }
    } catch (e) {
      // El servidor pide código MFA
      if (e.message === "Se requiere código MFA") {
        setMfaPending({ email: form.email, password: form.password });
        setTotpCode("");
      } else {
        toast(e.message, "error");
      }
    } finally {
      setLoading(false);
    }
  };

  /* ── Verificar código TOTP ── */
  const submitTotp = async () => {
    if (totpCode.length !== 6) { toast("El código debe tener 6 dígitos", "error"); return; }
    setLoading(true);
    try {
      const data = mfaPending.google ? await exchangeGoogle(sessionStorage.getItem('google_code'),totpCode) : await http("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: mfaPending.email, password: mfaPending.password, totp_code: totpCode }),
      });
      localStorage.setItem("token", data.token);
      localStorage.setItem("user", JSON.stringify(data.user));
      toast("¡Bienvenido de vuelta!");
      onLogin(data.user, data.token);
    } catch (e) {
      toast(e.message, "error");
      setTotpCode("");
    } finally {
      setLoading(false);
    }
  };

  const onKey      = (e) => { if (e.key === "Enter") submit(); };
  const onKeyTotp  = (e) => { if (e.key === "Enter") submitTotp(); };

  /* ── Pantalla TOTP ── */
  const totpScreen = (
    <div style={{ width: "100%", maxWidth: 400, animation: "fadeUp 0.4s ease both" }}>
      {/* Icono escudo */}
      <div style={{
        width: 64, height: 64, borderRadius: 18,
        background: G50, border: `2px solid ${G100}`,
        display: "flex", alignItems: "center", justifyContent: "center",
        marginBottom: 24,
      }}>
        <svg width={30} height={30} viewBox="0 0 24 24" fill="none"
          stroke={G700} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
        </svg>
      </div>

      <div style={{ marginBottom: "2rem" }}>
        <div style={{ fontSize: "0.72rem", letterSpacing: "0.1em", textTransform: "uppercase", color: G400, fontWeight: 600, marginBottom: "0.5rem" }}>
          Autenticación de dos factores
        </div>
        <h1 style={{ fontSize: "1.9rem", fontWeight: 400, color: TEXT, lineHeight: 1.2 }}>
          Código de verificación
        </h1>
        <p style={{ marginTop: "0.6rem", fontSize: "0.88rem", color: MUTED }}>
          Ingresa el código de 6 dígitos de tu app autenticadora (Google Authenticator, Authy, etc.)
        </p>
      </div>

      {/* Input OTP grande */}
      <div style={{ marginBottom: 20 }}>
        <input
          type="text"
          inputMode="numeric"
          aria-label="Código de verificación de seis dígitos"
          autoComplete="one-time-code"
          maxLength={6}
          value={totpCode}
          onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          onKeyDown={onKeyTotp}
          placeholder="000000"
          autoFocus
          style={{
            width: "100%", height: 64,
            background: "#fff", border: `2px solid ${totpCode.length === 6 ? G400 : BORDER}`,
            borderRadius: 12, padding: "0 20px",
            fontSize: "2rem", fontWeight: 700,
            color: TEXT, letterSpacing: "0.3em", textAlign: "center",
            outline: "none", transition: "border-color .2s, box-shadow .2s",
            boxSizing: "border-box",
          }}
          onFocus={(e) => { e.target.style.borderColor = G400; e.target.style.boxShadow = "0 0 0 3px rgba(99,153,34,.12)"; }}
          onBlur={(e)  => { e.target.style.borderColor = totpCode.length === 6 ? G400 : BORDER; e.target.style.boxShadow = "none"; }}
        />
      </div>

      <button
        onClick={submitTotp}
        disabled={loading || totpCode.length !== 6}
        style={{
          width: "100%", height: 50,
          background: loading || totpCode.length !== 6 ? G700 : G900,
          color: "#fff", border: "none", borderRadius: 10,
          fontSize: "0.92rem", fontWeight: 600,
          cursor: loading || totpCode.length !== 6 ? "not-allowed" : "pointer",
          opacity: totpCode.length !== 6 ? 0.7 : 1,
          display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
          transition: "all .2s",
        }}
      >
        {loading ? <Spin /> : "Verificar código"}
      </button>

      <button
        onClick={() => { setMfaPending(null); setTotpCode(""); }}
        style={{
          display: "block", margin: "1rem auto 0", background: "none", border: "none",
          color: MUTED, cursor: "pointer",
          fontSize: "0.84rem", fontWeight: 500, transition: "color .15s",
        }}
        onMouseEnter={(e) => (e.currentTarget.style.color = G700)}
        onMouseLeave={(e) => (e.currentTarget.style.color = MUTED)}
      >
        ← Volver al inicio de sesión
      </button>
    </div>
  );

  /* ── Formulario principal ── */
  return (
    <div className="auth-page">
      <AuthCarousel onBack={onBack} />

      <div className="auth-page__form">
        {/* ── Pantalla TOTP ── */}
        {mfaPending ? (
          totpScreen
        ) : (

        <div style={{ width: "100%", maxWidth: 400, animation: "fadeUp 0.5s ease both" }}>

          {onBack && (
            <button
              onClick={onBack}
              style={{
                display: "flex", alignItems: "center", gap: 6,
                background: "none", border: "none",
                color: MUTED, cursor: "pointer", padding: "0 0 1.5rem",
                fontSize: "0.82rem",
                fontWeight: 500, transition: "color .15s",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.color = G700)}
              onMouseLeave={(e) => (e.currentTarget.style.color = MUTED)}
            >
              <svg width={15} height={15} viewBox="0 0 24 24" fill="none"
                stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="15 18 9 12 15 6"/>
              </svg>
              Volver al catálogo
            </button>
          )}

          <div style={{ marginBottom: "2rem" }}>
            <div style={{ fontSize: "0.72rem", letterSpacing: "0.1em", textTransform: "uppercase", color: G400, fontWeight: 600, marginBottom: "0.5rem" }}>
              {mode === "login" ? "Bienvenido de vuelta" : "Crea tu cuenta"}
            </div>
            <h1 style={{ fontSize: "2rem", fontWeight: 400, color: TEXT, lineHeight: 1.2 }}>
              {mode === "login" ? "Inicia sesión" : "Únete gratis"}
            </h1>
            <p style={{ marginTop: "0.6rem", fontSize: "0.88rem", color: MUTED }}>
              {mode === "login" ? "Accede a tu cuenta para continuar." : "Elige tu tipo de cuenta y completa el formulario."}
            </p>
          </div>

          <div style={{ display: "flex", background: SAND_D, borderRadius: 10, padding: 4, marginBottom: "1.5rem", gap: 4 }}>
            {[
              { id: "login",    label: "Iniciar sesión" },
              { id: "register", label: "Registrarse"    },
            ].map(({ id, label }) => {
              const active = mode === id;
              return (
                <button
                  key={id}
                  aria-pressed={active}
                  onClick={() => setMode(id)}
                  style={{
                    flex: 1, height: 36, border: "none", borderRadius: 7, cursor: "pointer",
                    fontSize: "0.83rem",
                    fontWeight: active ? 600 : 500,
                    color: active ? G900 : MUTED,
                    background: active ? "#fff" : "transparent",
                    boxShadow: active ? "0 1px 4px rgba(0,0,0,.08)" : "none",
                    transition: "all .2s",
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {mode === "register" && (
            <>
              <div style={{ marginBottom: "1.5rem" }}>
                <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 500, color: MUTED, marginBottom: 8 }}>
                  Tipo de cuenta
                </label>
                <div style={{ display: "flex", background: SAND_D, borderRadius: 10, padding: 4, gap: 4 }}>
                  {[
                    { value: "cliente",  label: "Soy Cliente"  },
                    { value: "vendedor", label: "Soy Vendedor" },
                  ].map(({ value, label }) => {
                    const sel = form.rol === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={sel}
                        onClick={() => setForm((p) => ({ ...p, rol: value }))}
                        style={{
                          flex: 1, height: 36, border: "none", borderRadius: 7, cursor: "pointer",
                          fontSize: "0.83rem",
                          fontWeight: sel ? 600 : 500,
                          color: sel ? G900 : MUTED,
                          background: sel ? "#fff" : "transparent",
                          boxShadow: sel ? "0 1px 4px rgba(0,0,0,.08)" : "none",
                          transition: "all .2s",
                        }}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: "flex", gap: "0.75rem" }}>
                <div style={{ flex: 1 }}>
                  <Field label="Nombre completo" icon="user" value={form.nombre} onChange={set("nombre")} onKeyDown={onKey} placeholder="Ana García" />
                </div>
                <div style={{ flex: 1 }}>
                  <Field label="Teléfono (opcional)" icon="phone" type="tel" value={form.telefono} onChange={set("telefono")} onKeyDown={onKey} placeholder="5512345678" extra={{ maxLength: 10 }} />
                </div>
              </div>
            </>
          )}

          <Field label="Correo electrónico" icon="mail" type="email" value={form.email} onChange={set("email")} onKeyDown={onKey} placeholder="correo@ejemplo.com" />

          <Field
            label="Contraseña"
            icon="eye"
            type={showPwd ? "text" : "password"}
            value={form.password}
            onChange={set("password")}
            onKeyDown={onKey}
            placeholder="••••••••"
            hint={mode === "register" ? "Mín. 8 caracteres, 1 mayúscula y 1 carácter especial" : undefined}
            right={
              <button
                type="button"
                aria-label={showPwd ? "Ocultar contraseña" : "Mostrar contraseña"} onClick={() => setShowPwd((p) => !p)}
                style={{ position: "absolute", right: 14, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", cursor: "pointer", padding: 4, color: MUTED, display: "flex" }}
              >
                <Icon name="eye" size={16} />
              </button>
            }
          />

          {mode === "register" && form.rol === "vendedor" && (
            <Field
              label="RFC (opcional)"
              icon="shield"
              value={form.rfc}
              onChange={(e) => setForm((p) => ({ ...p, rfc: e.target.value.toUpperCase() }))}
              onKeyDown={onKey}
              placeholder="ABC010101AAA"
              extra={{ maxLength: 13, textTransform: "uppercase" }}
              hint="Persona moral: 12 chars · Persona física: 13 chars"
            />
          )}

          <button
            onClick={submit}
            disabled={loading}
            style={{
              width: "100%", height: 50,
              background: loading ? G700 : G900,
              color: "#fff", border: "none", borderRadius: 10,
              fontSize: "0.92rem", fontWeight: 600,
              cursor: loading ? "not-allowed" : "pointer",
              letterSpacing: "0.02em",
              transition: "background .2s, transform .1s",
              display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
              marginTop: "0.5rem",
            }}
            onMouseEnter={(e) => { if (!loading) e.currentTarget.style.background = G800; }}
            onMouseLeave={(e) => { if (!loading) e.currentTarget.style.background = G900; }}
          >
            {loading ? <Spin /> : (mode === "login" ? "Iniciar sesión" : "Crear cuenta")}
          </button>

          <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "1.25rem 0 1rem" }}>
            <div style={{ flex: 1, height: 1, background: BORDER }} />
            <span style={{ fontSize: "0.75rem", color: MUTED, whiteSpace: "nowrap" }}>
              o continuar con
            </span>
            <div style={{ flex: 1, height: 1, background: BORDER }} />
          </div>

          {oauthError && <p role="alert">{oauthError === 'cancelled' ? 'Cancelaste el acceso con Google.' : oauthError === 'unavailable' ? 'El acceso con Google no está disponible.' : 'No se pudo verificar el acceso con Google. Inicia sesión de nuevo.'}</p>}
          <button
            type="button"
            onClick={() => startGoogle().catch(()=>toast('No se pudo iniciar el acceso con Google','error'))}
            style={{
              width: "100%", height: 48,
              background: "#fff", border: `1.5px solid ${BORDER}`,
              borderRadius: 10, cursor: "pointer",
              fontSize: "0.9rem", fontWeight: 500, color: TEXT,
              display: "flex", alignItems: "center", justifyContent: "center", gap: 10,
              transition: "border-color .2s, box-shadow .2s",
            }}
            onMouseEnter={(e) => { e.currentTarget.style.borderColor = "#4285F4"; e.currentTarget.style.boxShadow = "0 0 0 3px rgba(66,133,244,.12)"; }}
            onMouseLeave={(e) => { e.currentTarget.style.borderColor = BORDER; e.currentTarget.style.boxShadow = "none"; }}
          >
            <svg width={20} height={20} viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg">
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
              <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.18 1.48-4.97 2.31-8.16 2.31-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
            </svg>
            Continuar con Google
          </button>

          <p style={{ marginTop: "1.5rem", textAlign: "center", fontSize: "0.84rem", color: MUTED }}>
            {mode === "login"
              ? <><span>¿No tienes cuenta? </span><button onClick={() => setMode("register")} style={{ background: "none", border: "none", color: G700, fontWeight: 600, cursor: "pointer", fontSize: "0.84rem" }}>Regístrate gratis</button></>
              : <><span>¿Ya tienes cuenta? </span><button onClick={() => setMode("login")} style={{ background: "none", border: "none", color: G700, fontWeight: 600, cursor: "pointer", fontSize: "0.84rem" }}>Inicia sesión</button></>
            }
          </p>
        </div>

        )} {/* fin mfaPending ternario */}
      </div>
    </div>
  );
};

export default AuthPage;
