import { useEffect, useState, type ReactNode } from "react";
import { ipc } from "@/ipc/types";

export function CharehAccountGate({ children }: { children: ReactNode }) {
  const [view, setView] = useState<
    "loading" | "hosted" | "phone" | "code" | "signed"
  >("loading");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [skipped, setSkipped] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (sessionStorage.getItem("chareh-account-skip")) {
      setSkipped(true);
      return;
    }
    void ipc.charehAccount
      .status()
      .then((s) => setView(s.signedIn ? "signed" : "hosted"))
      .catch(() => setView("hosted"));
  }, []);
  // The desktop should open directly to the workspace. Account status and
  // sign-in are available from the persistent title-bar account menu.
  if (skipped || view === "loading" || view === "hosted" || view === "signed") {
    return <>{children}</>;
  }
  const skip = () => {
    sessionStorage.setItem("chareh-account-skip", "1");
    setSkipped(true);
  };
  const send = () =>
    void ipc.charehAccount
      .requestOTP({ phone })
      .then(() => {
        setError("");
        setView("code");
      })
      .catch((e) =>
        setError(e instanceof Error ? e.message : "ارسال کد ناموفق بود."),
      );
  const verify = () =>
    void ipc.charehAccount
      .verifyOTP({
        phone,
        code,
        deviceName: "دسکتاپ چاره",
        devicePlatform: navigator.platform,
      })
      .then(() => {
        setError("");
        setView("signed");
      })
      .catch((e) =>
        setError(e instanceof Error ? e.message : "کد نامعتبر یا منقضی است."),
      );
  return (
    <section
      className="flex min-h-screen items-center justify-center bg-background p-6"
      dir="rtl"
    >
      <div className="w-full max-w-md rounded-xl border bg-card p-7">
        <h1 className="text-2xl font-bold">چاره</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          برای همگام‌سازی حساب کاربری و افزونه‌ها وارد شوید.
        </p>

        {view === "phone" && (
          <div className="mt-6 space-y-3">
            <input
              className="w-full rounded border bg-background p-2"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="09121234567"
              inputMode="tel"
            />
            <button
              className="w-full cursor-pointer rounded bg-primary px-4 py-2 text-primary-foreground"
              onClick={send}
            >
              دریافت کد ورود
            </button>
          </div>
        )}
        {view === "code" && (
          <div className="mt-6 space-y-3">
            <input
              className="w-full rounded border bg-background p-2"
              value={code}
              onChange={(e) =>
                setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
              }
              placeholder="کد شش‌رقمی"
              inputMode="numeric"
            />
            <button
              className="w-full cursor-pointer rounded bg-primary px-4 py-2 text-primary-foreground"
              onClick={verify}
            >
              ورود
            </button>
            <button
              className="w-full cursor-pointer text-sm underline"
              onClick={() => setView("phone")}
            >
              بازگشت
            </button>
          </div>
        )}
        <button
          className="mt-5 w-full cursor-pointer text-sm text-muted-foreground underline"
          onClick={skip}
        >
          فعلاً رد کن
        </button>
        {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
      </div>
    </section>
  );
}
