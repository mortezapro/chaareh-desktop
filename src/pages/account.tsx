import { UserRound } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { accountSections } from "@/components/account-sections";

export default function AccountPage({ section }: { section: string }) {
  const current =
    accountSections.find((item) => item.id === section) ?? accountSections[0];
  const Icon = current.icon;
  return (
    <main dir="rtl" className="mx-auto w-full max-w-4xl px-5 py-10 sm:px-10">
      <header className="mb-8 flex items-center gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl border border-primary/25 bg-primary/15">
          <Icon className="size-5" aria-hidden="true" />
        </span>
        <div>
          <h1 className="text-2xl font-semibold">{current.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {current.description}
          </p>
        </div>
      </header>
      <p className="mb-6 rounded-xl border border-dashed border-border bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
        این صفحه فعلاً پیش‌نمایش طراحی است؛ اطلاعاتی ذخیره یا تغییری در حساب اعمال
        نمی‌شود.
      </p>
      <section className="rounded-2xl border border-border bg-card p-6 sm:p-8">
        {current.id === "profile" && (
          <>
            <div className="mb-8 flex items-center gap-4">
              <span className="grid size-16 place-items-center rounded-full bg-muted">
                <UserRound
                  className="size-7 text-muted-foreground"
                  aria-hidden="true"
                />
              </span>
              <div>
                <h2 className="font-medium">تصویر پروفایل</h2>
                <Button variant="outline" size="sm" className="mt-2" disabled>
                  تغییر تصویر
                </Button>
              </div>
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="نام نمایشی" />
              <Field label="ایمیل" />
            </div>
            <Button className="mt-6" disabled>
              ذخیره تغییرات
            </Button>
          </>
        )}
        {current.id === "billing" && (
          <>
            <h2 className="mb-5 font-semibold">وضعیت اشتراک</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {["طرح فعلی", "اعتبار باقی‌مانده"].map((label) => (
                <div
                  key={label}
                  className="rounded-xl border border-border bg-muted/20 p-5"
                >
                  <p className="text-sm text-muted-foreground">{label}</p>
                  <p className="mt-3 text-sm">هنوز متصل نشده</p>
                </div>
              ))}
            </div>
            <div className="mt-5 flex flex-wrap gap-3">
              <Button disabled>مدیریت اشتراک</Button>
              <Button variant="outline" disabled>
                افزایش اعتبار
              </Button>
            </div>
            <div className="mt-8 border-t border-border pt-6">
              <h2 className="font-medium">تاریخچه پرداخت‌ها</h2>
              <p className="mt-3 text-sm text-muted-foreground">
                تاریخچه پرداخت‌ها پس از اتصال این بخش نمایش داده می‌شود.
              </p>
            </div>
          </>
        )}
        {current.id === "settings" && (
          <>
            <h2 className="mb-6 font-semibold">ترجیحات حساب</h2>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="زبان حساب" />
              <Field label="منطقه زمانی" />
            </div>
            <div className="mt-8 border-t border-border pt-6">
              <h2 className="font-medium">امنیت حساب</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                مدیریت رمز عبور و نشست‌های فعال در این بخش قرار می‌گیرد.
              </p>
              <Button className="mt-4" variant="outline" disabled>
                مدیریت امنیت
              </Button>
            </div>
            <Button className="mt-6" disabled>
              ذخیره تنظیمات
            </Button>
          </>
        )}
      </section>
    </main>
  );
}

function Field({ label }: { label: string }) {
  return (
    <label className="flex flex-col gap-2 text-sm font-medium">
      {label}
      <Input disabled placeholder="هنوز متصل نشده" />
    </label>
  );
}
