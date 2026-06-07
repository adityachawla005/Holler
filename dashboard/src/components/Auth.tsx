import { useState } from "react";
import { supabase } from "../lib/supabase";

interface Props {
  onAuthenticated: () => void;
}

type AuthMode = "login" | "signup";

export function Auth({ onAuthenticated }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<AuthMode>("login");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);

    try {
      if (mode === "login") {
        const { error: authError } = await supabase!.auth.signInWithPassword({
          email,
          password,
        });
        if (authError) {
          setError(authError.message);
        } else {
          onAuthenticated();
        }
      } else {
        const { error: authError } = await supabase!.auth.signUp({
          email,
          password,
        });
        if (authError) {
          setError(authError.message);
        } else {
          setMessage("Check your email for a confirmation link.");
        }
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="min-h-screen flex items-center justify-center font-sans"
      style={{ background: "#030a06", color: "#f0fdf4" }}
    >
      <div
        className="w-full max-w-sm rounded-xl p-8"
        style={{
          background: "rgba(16,185,129,0.04)",
          border: "1px solid rgba(16,185,129,0.15)",
          boxShadow: "0 0 40px rgba(16,185,129,0.08)",
        }}
      >
        {/* Logo */}
        <h1
          className="text-3xl font-bold tracking-tight text-center mb-8"
          style={{ color: "#10b981", letterSpacing: "0.08em" }}
        >
          HOLLER
        </h1>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="email"
              className="text-xs uppercase tracking-widest"
              style={{ color: "#6ee7b7", opacity: 0.7 }}
            >
              Email
            </label>
            <input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="rounded-lg px-3 py-2 text-sm outline-none"
              style={{
                background: "rgba(16,185,129,0.06)",
                border: "1px solid rgba(16,185,129,0.2)",
                color: "#d1fae5",
              }}
              placeholder="you@example.com"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="password"
              className="text-xs uppercase tracking-widest"
              style={{ color: "#6ee7b7", opacity: 0.7 }}
            >
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="rounded-lg px-3 py-2 text-sm outline-none"
              style={{
                background: "rgba(16,185,129,0.06)",
                border: "1px solid rgba(16,185,129,0.2)",
                color: "#d1fae5",
              }}
              placeholder="••••••••"
            />
          </div>

          {error && (
            <p className="text-xs rounded-lg px-3 py-2" style={{ background: "rgba(239,68,68,0.1)", color: "#fca5a5", border: "1px solid rgba(239,68,68,0.2)" }}>
              {error}
            </p>
          )}

          {message && (
            <p className="text-xs rounded-lg px-3 py-2" style={{ background: "rgba(16,185,129,0.1)", color: "#6ee7b7", border: "1px solid rgba(16,185,129,0.2)" }}>
              {message}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="mt-2 py-2 rounded-lg text-sm font-medium transition-all"
            style={{
              background: loading ? "rgba(5,150,105,0.4)" : "#059669",
              color: "#f0fdf4",
              cursor: loading ? "not-allowed" : "pointer",
              boxShadow: loading ? "none" : "0 0 12px rgba(16,185,129,0.3)",
            }}
          >
            {loading ? "..." : mode === "login" ? "Sign In" : "Create Account"}
          </button>
        </form>

        <p className="text-xs text-center mt-6" style={{ color: "#6ee7b7", opacity: 0.6 }}>
          {mode === "login" ? (
            <>
              No account?{" "}
              <button
                onClick={() => { setMode("signup"); setError(null); setMessage(null); }}
                className="underline hover:opacity-100 transition-opacity"
                style={{ color: "#6ee7b7" }}
              >
                Create one
              </button>
            </>
          ) : (
            <>
              Have an account?{" "}
              <button
                onClick={() => { setMode("login"); setError(null); setMessage(null); }}
                className="underline hover:opacity-100 transition-opacity"
                style={{ color: "#6ee7b7" }}
              >
                Sign in
              </button>
            </>
          )}
        </p>
      </div>
    </div>
  );
}
