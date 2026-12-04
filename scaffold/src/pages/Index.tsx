import { MadeWithchareh } from "@/components/made-with-chareh";

const Index = () => (
  <main dir="rtl" className="min-h-screen bg-white text-[#17152d]">
    <div className="mx-auto flex min-h-screen max-w-3xl flex-col items-center justify-center px-6 py-16 text-center">
      <div className="mb-10 grid h-14 w-14 place-items-center rounded-2xl bg-[#29235c] text-2xl font-bold text-white">
        چ
      </div>
      <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">چاره</h1>
      <p className="mt-5 max-w-md text-base leading-8 text-[#73798b] sm:text-lg">
        اینجا نقطه‌ی شروع ایده‌ی توست.
      </p>
      <div className="mt-12 h-px w-16 bg-[#d9dbe5]" />
      <p className="mt-5 text-sm text-[#9a9eac]">
        با آرامش بساز، با چاره پیش برو.
      </p>
      <MadeWithchareh />
    </div>
  </main>
);

export default Index;
