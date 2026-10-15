import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { Shield, KeyRound, LogIn, AlertTriangle, Loader2, ShieldCheck } from "lucide-react";
import { useElectron } from "../ipc/useElectron";
import { checkInForStation } from "../attendance/checkInForStation";
import { describeSessionEnd, describeSignInError } from "../auth/loginMessages";
import type { ElectronLoginResult, ElectronRole } from "../../types/electron";

const MONO = "'Share Tech Mono', monospace";
const GROTESK = "'Exo 2', sans-serif";
const BRAND = "'Orbitron', sans-serif";

const ROLE_HOME: Record<ElectronRole, string> = {
  admin: "/dashboard",
  professor: "/professor-dashboard",
  student: "/student-dashboard",
};

type Mode = "student" | "faculty" | "admin";
type Phase = "idle" | "waiting" | "finishing";

const MODES: { id: Mode; label: string }[] = [
  { id: "student", label: "Student" },
  { id: "faculty", label: "Faculty" },
  { id: "admin", label: "Admin" },
];

/** Class codes use no I, L, O, 0 or 1, so a code read off a board cannot be mistyped as one of those. */
const cleanClassCode = (v: string) => v.toUpperCase().replace(/[^ABCDEFGHJKMNPQRSTUVWXYZ2-9]/g, "").slice(0, 6);

const inputStyle = { background: "#0f1a2a", borderColor: "#1e2e48", fontFamily: MONO } as const;

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const api = useElectron();
  const [mode, setMode] = useState<Mode>("student");
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [options, setOptions] = useState({ google: false, adminSignIn: true, reachable: true });

  const [classCode, setClassCode] = useState("");
  const [identity, setIdentity] = useState("");
  const [name, setName] = useState("");
  const [facultyCode, setFacultyCode] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [passphrase, setPassphrase] = useState("");

  const [code, setCode] = useState("");
  const [labEmail, setLabEmail] = useState("");
  const [showVisitor, setShowVisitor] = useState(false);

  // Why the person arrived here without asking to (idle sign-out, expired session).
  const endedReason = (location.state as { reason?: string } | null)?.reason;
  const notice = describeSessionEnd(endedReason);

  useEffect(() => {
    let alive = true;
    api.auth
      .config()
      .then((c) => alive && setOptions({ google: c.google, adminSignIn: c.adminSignIn, reachable: c.reachable }))
      .catch(() => undefined);
    // Leaving the page while a sign-in window is open would leave the listener waiting.
    return () => {
      alive = false;
      void api.auth.cancel();
    };
  }, [api]);

  const finish = async (result: ElectronLoginResult) => {
    setPassphrase("");
    if (!result.ok) {
      setError(describeSignInError(result.error, result.detail));
      setPhase("idle");
      return;
    }
    setPhase("finishing");
    const user = result.user;
    if (user.role === "student") {
      try {
        await checkInForStation(api, user.email, result.classId);
      } catch {
        /* Attendance sync is best-effort when the cloud is unavailable; it is retried in the background. */
      }
    }
    navigate(ROLE_HOME[user.role], { replace: true });
  };

  const run = async (attempt: () => Promise<ElectronLoginResult>) => {
    setError(null);
    setPhase("finishing");
    await finish(await attempt());
  };

  const submitStudent = (e: React.FormEvent) => {
    e.preventDefault();
    void run(() => api.auth.classLogin({ code: classCode, identity: identity.trim(), name: name.trim() }));
  };
  const submitFaculty = (e: React.FormEvent) => {
    e.preventDefault();
    void run(() => api.auth.classLogin({ code: facultyCode }));
  };
  const submitAdmin = (e: React.FormEvent) => {
    e.preventDefault();
    void run(() => api.auth.adminLogin({ email: adminEmail.trim(), passphrase }));
  };
  const submitVisitor = (e: React.FormEvent) => {
    e.preventDefault();
    void run(() => api.auth.codeLogin(code, labEmail.trim()));
  };

  const signInWithGoogle = async () => {
    setError(null);
    setPhase("waiting");
    await finish(await api.auth.googleLogin());
  };

  const busy = phase !== "idle";
  const wantsName = identity.includes("@");

  const Label = ({ children }: { children: React.ReactNode }) => (
    <label className="block text-[#4a6fa5] tracking-widest uppercase" style={{ fontSize: "9px", fontFamily: MONO }}>
      {children}
    </label>
  );
  const Submit = ({ disabled, children }: { disabled?: boolean; children: React.ReactNode }) => (
    <button
      type="submit"
      disabled={busy || disabled}
      className="w-full flex items-center justify-center gap-3 py-3 rounded-sm tracking-widest uppercase transition-all hover:opacity-90 active:scale-[0.98] disabled:opacity-40"
      style={{ background: "#c5d5ea", color: "#0d1320", fontSize: "11px", fontFamily: MONO }}
    >
      {phase === "finishing" ? "Signing in…" : children}
      <LogIn size={14} />
    </button>
  );

  return (
    <div
      className="h-full w-full flex flex-col relative overflow-hidden min-h-0"
      style={{ background: "#0d1320", fontFamily: GROTESK }}
    >
      <CornerBracket position="top-left" />
      <CornerBracket position="top-right-main" />
      <CornerBracket position="bottom-left" />
      <CornerBracket position="bottom-right" />

      <div className="flex-1 flex items-center justify-center px-8 py-16 relative">
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none select-none" style={{ zIndex: 0 }}>
          <div
            className="text-[#1a2540] font-black tracking-tighter leading-none"
            style={{ fontSize: "clamp(180px, 25vw, 340px)", opacity: 0.6, fontFamily: BRAND }}
          >
            RUNA
          </div>
        </div>

        <div className="relative z-[var(--z-banner)] w-full max-w-5xl flex flex-col md:flex-row items-center gap-12">
          <div className="flex-1 min-w-0">
            <p className="text-[#4a6fa5] tracking-widest uppercase mb-3" style={{ fontSize: "11px", fontFamily: MONO }}>
              System Authentication Required
            </p>
            <h1
              className="text-[#7eb5f5] font-black leading-tight mb-4"
              style={{ fontSize: "clamp(48px, 7vw, 80px)", fontFamily: BRAND, letterSpacing: "0.05em" }}
            >
              RUNA
            </h1>
            <div className="w-16 h-[2px] bg-[#2a3a55] mb-5" />
            <p className="text-[#4a6fa5] max-w-sm" style={{ fontSize: "14px" }}>
              Robotic Unified Network Agent.
            </p>
            <p className="text-[#2a3a55] max-w-sm mt-6" style={{ fontSize: "11px", fontFamily: MONO }}>
              Students: enter the class code your instructor shows in the lab, then your student number. Signing in
              records your attendance for the class.
            </p>
          </div>

          <div
            className="w-full md:w-[380px] shrink-0 rounded-lg border border-[#1e2e48] relative overflow-hidden"
            style={{ background: "#131e30" }}
          >
            <div className="px-7 pt-6 pb-0 flex items-center justify-between">
              <div>
                <p className="text-[#4a6080] tracking-widest uppercase" style={{ fontSize: "8px", fontFamily: MONO }}>
                  PCU-Dasmariñas
                </p>
                <p className="text-[#c5d5ea] mt-0.5" style={{ fontSize: "14px" }}>Sign in to the lab</p>
              </div>
              <div
                className="w-9 h-9 rounded-full flex items-center justify-center border"
                style={{ background: "#101e30", borderColor: "#3a6fff40" }}
              >
                <ShieldCheck size={16} className="text-[#3a6fff]" />
              </div>
            </div>

            <div className="px-7 pt-4 pb-7 space-y-4">
              <div className="flex rounded-sm border border-[#1e2e48] overflow-hidden" role="tablist">
                {MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="tab"
                    aria-selected={mode === m.id}
                    disabled={busy}
                    onClick={() => {
                      setMode(m.id);
                      setError(null);
                    }}
                    className="flex-1 py-2 tracking-widest uppercase transition-colors disabled:opacity-50"
                    style={{
                      fontSize: "10px",
                      fontFamily: MONO,
                      background: mode === m.id ? "#1c2c48" : "#0f1a2a",
                      color: mode === m.id ? "#7eb5f5" : "#4a6080",
                    }}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {notice && !error && (
                <div
                  className="flex items-start gap-2 rounded-sm border px-3 py-2 text-[#e8a83a]"
                  style={{ fontSize: "11px", fontFamily: MONO, borderColor: "#e8a83a55", background: "#e8a83a12" }}
                >
                  <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                  <span>{notice}</span>
                </div>
              )}

              {!options.reachable && (
                <div
                  className="flex items-start gap-2 rounded-sm border px-3 py-2 text-[#e8a83a]"
                  style={{ fontSize: "11px", fontFamily: MONO, borderColor: "#e8a83a55", background: "#e8a83a12" }}
                >
                  <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                  <span>Cannot reach the Runa server. Check the network; sign-in needs it.</span>
                </div>
              )}

              {mode === "student" && (
                <form onSubmit={submitStudent} className="space-y-3">
                  <div className="space-y-1">
                    <Label>Class code</Label>
                    <input
                      autoFocus
                      value={classCode}
                      onChange={(e) => setClassCode(cleanClassCode(e.target.value))}
                      placeholder="ABC234"
                      maxLength={6}
                      autoComplete="off"
                      className="w-full rounded-sm px-4 py-3 text-[#c5d5ea] placeholder-[#2e4060] border outline-none tracking-[0.4em] text-center"
                      style={{ ...inputStyle, fontSize: "16px" }}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Student number or @pcu.edu.ph email</Label>
                    <input
                      value={identity}
                      onChange={(e) => setIdentity(e.target.value)}
                      placeholder="2021-00123"
                      autoComplete="off"
                      className="w-full rounded-sm px-3 py-2.5 text-[#c5d5ea] placeholder-[#2e4060] border outline-none"
                      style={{ ...inputStyle, fontSize: "13px" }}
                    />
                  </div>
                  {wantsName && (
                    <div className="space-y-1">
                      <Label>Your name (if you are not on the class list)</Label>
                      <input
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        autoComplete="off"
                        className="w-full rounded-sm px-3 py-2.5 text-[#c5d5ea] border outline-none"
                        style={{ ...inputStyle, fontSize: "13px" }}
                      />
                    </div>
                  )}
                  <Submit disabled={classCode.length !== 6 || !identity.trim()}>Sign in to class</Submit>
                  <p className="text-[#4a6080]" style={{ fontSize: "9px", fontFamily: MONO }}>
                    Codes use no letters I, L, O and no numbers 0 or 1. The code works only in this lab, while the class is
                    in session.
                  </p>
                </form>
              )}

              {mode === "faculty" && (
                <form onSubmit={submitFaculty} className="space-y-3">
                  <div className="space-y-1">
                    <Label>Faculty code for your class</Label>
                    <input
                      autoFocus
                      value={facultyCode}
                      onChange={(e) => setFacultyCode(cleanClassCode(e.target.value))}
                      placeholder="XYZ789"
                      maxLength={6}
                      autoComplete="off"
                      className="w-full rounded-sm px-4 py-3 text-[#c5d5ea] placeholder-[#2e4060] border outline-none tracking-[0.4em] text-center"
                      style={{ ...inputStyle, fontSize: "16px" }}
                    />
                  </div>
                  <Submit disabled={facultyCode.length !== 6}>Sign in as faculty</Submit>
                  <p className="text-[#4a6080]" style={{ fontSize: "9px", fontFamily: MONO }}>
                    This is not the code you show students. IT gives you the faculty code for each of your classes.
                  </p>
                </form>
              )}

              {mode === "admin" && (
                <form onSubmit={submitAdmin} className="space-y-3">
                  <div className="space-y-1">
                    <Label>Administrator email</Label>
                    <input
                      autoFocus
                      type="email"
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      placeholder="name@pcu.edu.ph"
                      autoComplete="off"
                      className="w-full rounded-sm px-3 py-2.5 text-[#c5d5ea] placeholder-[#2e4060] border outline-none"
                      style={{ ...inputStyle, fontSize: "13px" }}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Passphrase</Label>
                    <input
                      type="password"
                      value={passphrase}
                      onChange={(e) => setPassphrase(e.target.value)}
                      autoComplete="off"
                      className="w-full rounded-sm px-3 py-2.5 text-[#c5d5ea] border outline-none"
                      style={{ ...inputStyle, fontSize: "13px" }}
                    />
                  </div>
                  <Submit disabled={!adminEmail.trim() || !passphrase}>Sign in as administrator</Submit>
                  {!options.adminSignIn && (
                    <p className="text-[#e8a83a]" style={{ fontSize: "9px", fontFamily: MONO }}>
                      Administrator sign-in is not set up on the server yet.
                    </p>
                  )}
                </form>
              )}

              {phase === "waiting" && (
                <div className="space-y-3">
                  <div className="flex items-center gap-3 text-[#7eb5f5]" style={{ fontSize: "12px" }}>
                    <Loader2 size={16} className="animate-spin shrink-0" />
                    <span>A sign-in window opened. Choose your @pcu.edu.ph account there.</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void api.auth.cancel()}
                    className="w-full py-2.5 rounded-sm border tracking-widest uppercase text-[#8fa6c4] hover:text-[#c5d5ea] transition-colors"
                    style={{ borderColor: "#2a3a55", fontSize: "10px", fontFamily: MONO }}
                  >
                    Cancel
                  </button>
                </div>
              )}

              {error && (
                <div className="flex items-start gap-2 text-[#e05c6a]" style={{ fontSize: "11px", fontFamily: MONO }}>
                  <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="pt-1 space-y-2">
                {options.google && phase !== "waiting" && (
                  <button
                    type="button"
                    onClick={() => void signInWithGoogle()}
                    disabled={busy}
                    className="w-full flex items-center justify-center gap-2 py-2.5 rounded-sm border border-[#2a3a55] text-[#8fa6c4] hover:border-[#4a6fa5] hover:text-[#7eb5f5] transition-all disabled:opacity-50"
                    style={{ background: "#0f1a2a", fontSize: "10px", fontFamily: MONO }}
                  >
                    <LogIn size={13} />
                    Sign in with Google instead
                  </button>
                )}
                {!showVisitor ? (
                  <button
                    type="button"
                    onClick={() => setShowVisitor(true)}
                    disabled={busy}
                    className="w-full flex items-center justify-center gap-2 py-2.5 rounded-sm border border-[#2a3a55] text-[#4a6080] hover:border-[#4a6fa5] hover:text-[#7eb5f5] transition-all disabled:opacity-50"
                    style={{ background: "#0f1a2a", fontSize: "10px", fontFamily: MONO }}
                  >
                    <KeyRound size={13} />
                    Open lab or visitor: I have a lab code
                  </button>
                ) : (
                  <form onSubmit={submitVisitor} className="space-y-2">
                    <Label>Lab code (from lab staff)</Label>
                    <input
                      autoFocus
                      value={code}
                      onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^0-9A-F]/g, "").slice(0, 6))}
                      placeholder="ABC123"
                      inputMode="text"
                      maxLength={6}
                      className="w-full rounded-sm px-4 py-3 text-[#c5d5ea] placeholder-[#2e4060] border outline-none tracking-[0.4em] text-center"
                      style={{ ...inputStyle, fontSize: "16px" }}
                    />
                    <Label>Your @pcu.edu.ph email (students; leave blank if you are a visitor)</Label>
                    <input
                      type="email"
                      value={labEmail}
                      onChange={(e) => setLabEmail(e.target.value)}
                      placeholder="name@pcu.edu.ph"
                      autoComplete="off"
                      className="w-full rounded-sm px-3 py-2.5 text-[#c5d5ea] placeholder-[#2e4060] border outline-none"
                      style={{ ...inputStyle, fontSize: "13px" }}
                    />
                    <button
                      type="submit"
                      disabled={busy || code.length !== 6}
                      className="w-full py-2.5 rounded-sm tracking-widest uppercase disabled:opacity-40"
                      style={{ background: "#2a5080", color: "#c5d5ea", fontSize: "10px", fontFamily: MONO }}
                    >
                      Use code
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between px-8 pb-6 relative z-[var(--z-banner)]">
        <div className="flex items-center gap-2 border border-[#1e2e48] bg-[#111d30] px-4 py-2 rounded-sm">
          <Shield size={12} className="text-[#4a6fa5]" />
          <span className="text-[#c5d5ea] tracking-widest uppercase" style={{ fontSize: "9px", fontFamily: MONO }}>
            System Protection: Active
          </span>
        </div>
        <span className="text-[#2a3a55] tracking-widest uppercase" style={{ fontSize: "9px", fontFamily: MONO }}>
          PCU-Dasmariñas · RUNA
        </span>
        <span className="text-[#2a3a55] tracking-widest uppercase" style={{ fontSize: "9px", fontFamily: MONO }}>
          © RUNA
        </span>
      </div>
    </div>
  );
}

function CornerBracket({ position }: { position: string }) {
  const size = 20;
  const thickness = 2;
  const color = "#2a3a55";

  const styles: Record<string, React.CSSProperties> = {
    "top-left": { position: "absolute", top: 12, left: 12, width: size, height: size, borderTop: `${thickness}px solid ${color}`, borderLeft: `${thickness}px solid ${color}` },
    "top-right-main": { position: "absolute", top: 12, right: 12, width: size, height: size, borderTop: `${thickness}px solid ${color}`, borderRight: `${thickness}px solid ${color}` },
    "bottom-left": { position: "absolute", bottom: 12, left: 12, width: size, height: size, borderBottom: `${thickness}px solid ${color}`, borderLeft: `${thickness}px solid ${color}` },
    "bottom-right": { position: "absolute", bottom: 12, right: 12, width: size, height: size, borderBottom: `${thickness}px solid ${color}`, borderRight: `${thickness}px solid ${color}` },
  };

  return <div style={styles[position]} />;
}
