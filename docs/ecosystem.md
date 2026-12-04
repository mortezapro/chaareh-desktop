# مجموعهٔ چاره

چاره از چند پروژه تشکیل شده است. این صفحه نقش پوشه‌های هم‌سطح `electron-app` را بر اساس سورس و گزارش‌های محلی معرفی می‌کند. گزارش پیاده‌سازی، وضعیت فعلی Production را تضمین نمی‌کند.

| پوشه                      | نقش                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------ |
| `electron-app`            | محیط توسعهٔ Desktop با Electron و React؛ Chat، Agent، Editor، Preview، Git و اتصال‌های پروژه |
| `chareh-backend`          | API با Go؛ هویت و Session، اجرای Managed AI، اعتبار و Billing، Team، Release و Update      |
| `chareh-client-dashboard` | پنل حساب با React و سرور Node.js؛ اشتراک، خرید، مصرف، Team و تجربهٔ حساب                    |
| `chareh-landing`          | وب‌سایت معرفی فارسی با Next.js و RTL                                                        |
| `chareh-blog`             | وب‌سایت محتوا با Next.js و MySQL، همراه CMS و ابزارهای Laravel Admin                        |
| `desktop-app`             | پروژهٔ مستقل Desktop؛ طبق README آن، اجرای AI هنوز متصل نیست                                |
| `deploy`                  | تنظیمات استقرار، Release و ابزارهای عملیات                                                 |
| `model-routing-report`    | داده، منابع و گزارش مقایسه و Routing مدل‌ها                                                 |
| `token-audit-2026-11-05`  | گزارش و ابزار بررسی مصرف Token                                                             |
| `output`                  | خروجی بررسی‌ها، تصاویر، Buildها و نمونه‌های تولیدشده                                         |
| `.docker-image-tmp`       | فایل‌های استخراج‌شدهٔ Image و خروجی موقت Docker                                               |

## ارتباط بخش‌ها

Desktop مسئول فایل‌ها، اجرای محلی و نمایش نتیجه است. Backend هویت مرکزی و اجرای Managed را مدیریت می‌کند. Dashboard رابط حساب و Billing را فراهم می‌کند. Landing و Blog مسیر معرفی و محتوای محصول‌اند.

در حالت Managed، حساب، موجودی و تنظیمات Backend بر پذیرش درخواست اثر دارند. در مسیر Provider شخصی، اتصال Model به تنظیمات همان Provider وابسته است. محلی بودن Editor به معنی محلی بودن پردازش همهٔ درخواست‌های AI نیست.

## اجرا

Compose پوشهٔ والد سرویس‌های مشترک را راه‌اندازی می‌کند. Electron جدا اجرا می‌شود.

```sh
npm run backend:up
npm start
```

برای اجرای مستقل این مخزن، API و سرویس‌های لازم را مطابق `.env.example` معرفی کنید. فایل‌های خروجی، گزارش‌های تاریخ‌دار و تنظیمات Deployment را به‌عنوان شواهد همان محیط بخوانید.
