# چاره

**ایده‌ات را بنویس، برنامه‌ات را بساز.**

[English](README.md) · فارسی

چاره یک محیط توسعه با AI، ساخته‌شده با Electron و React است. پروژه بسازید یا Import کنید، با Agent کار کنید، کد را ویرایش کنید و نتیجه را در Live Preview ببینید.

![محیط اصلی برنامهٔ چاره](docs/images/chareh-desktop.png)

## Live Preview

پروژه را کنار محیط Chat اجرا کنید. تصویر زیر اجرای محلی نمونهٔ Nova Board را در پنل Preview چاره نشان می‌دهد.

![اجرای Nova Board در Live Preview چاره](docs/images/chareh-preview.png)

## امکانات

- **محیط AI** — Chat، برنامه‌ریزی، اجرای Tool و همکاری Subagentها.
- **کد و Preview** — Editor داخلی، Live Preview، Runtime Log و نمایش خطاها.
- **مالکیت پروژه** — سورس محلی، Git و بازیابی نسخه‌ها.
- **Database** — اتصال SQLite، MySQL و PostgreSQL با تنظیمات جداگانهٔ محیط‌ها.
- **Framework Runtime** — اجرای پروژه‌های Node.js و پروژه‌های پشتیبانی‌شدهٔ Laravel، ASP.NET Core، Django، Flask، FastAPI و Starlette.
- **تجربهٔ فارسی** — پشتیبانی از فارسی و RTL، چند زبان و Theme روشن و تیره.

Managed AI و Integrationهای بیرونی به سرویس، حساب و تنظیمات مربوط وابسته‌اند. دامنهٔ گسترده‌تر محصول در [فهرست امکانات](docs/features-fa.md) آمده است.

## شروع کار

Node.js 24 و Git را نصب کنید. سپس از پوشهٔ همین مخزن اجرا کنید.

```sh
npm ci
npm run init-precommit
npm run dev
```

هر Framework به ابزارهای توسعهٔ خودش نیاز دارد. جزئیات در [راهنمای Runtime](docs/runtime-adapters.md) آمده است.

### سرویس‌های Backend

اگر مجموعهٔ کامل چاره را دارید، سرویس‌های هم‌سطح را اجرا کنید.

```sh
npm run backend:up
```

این دستور به `../compose.yaml` نیاز دارد. برای API دیگر، `chareh_PLUGIN_API_URL` را مطابق `.env.example` تنظیم کنید. [راهنمای مجموعه](docs/ecosystem.md) ارتباط پروژه‌ها را توضیح می‌دهد.

## توسعه

```sh
npm run fmt:check
npm run lint
npm run ts
npm test -- path/to/file.test.ts
```

دستور Lint می‌تواند فایل‌ها را تغییر دهد. Diff را پس از اجرا بررسی کنید.

برای E2E، پیش از اجرای Playwright از برنامه Build بگیرید.

```sh
npm run build
npm run e2e
```

دستور `npm run build` بستهٔ E2E می‌سازد. بسته‌بندی Release به تنظیمات Production و بررسی Signing نیاز دارد. پیش از تغییر کد، [راهنمای مشارکت](CONTRIBUTING.md) را بخوانید.

## داده و دسترسی

فایل‌ها و Development Server می‌توانند روی سیستم شما بمانند. درخواست AI به Provider انتخاب‌شده یا سرویس Managed ارسال می‌شود. کد پروژهٔ محلی با دسترسی حساب سیستم‌عامل اجرا می‌شود. پیش از اتصال API Key، MCP server یا سرویس Deploy، دسترسی‌ها را بررسی کنید.

## مستندات

- [معماری](docs/architecture.md)
- [معماری Agent](docs/agent_architecture.md)
- [Framework Runtime](docs/runtime-adapters.md)
- [Database پروژه](docs/project-databases.md)
- [سیاست امنیت](SECURITY.md)
- [مشارکت](CONTRIBUTING.md)

## ارتباط

برای پرسش، بازخورد و همکاری از طریق Telegram پیام بدهید. [@mortezagoodarzi1](https://t.me/mortezagoodarzi1)

آسیب‌پذیری‌ها را به‌صورت خصوصی و مطابق [SECURITY.md](SECURITY.md) گزارش کنید.

## اجرای نسخهٔ قابل‌حمل ویندوز

از ریشهٔ مخزن، در حالی که متغیر `E2E_TEST_BUILD` تنظیم نشده است، `npm run make` را اجرا کنید.
برای اجرای بدون نصب، فایل `چاره.exe` را از داخل `out/چاره-win32-x64/` باز کنید.
برای جابه‌جایی یا فشرده‌سازی نسخهٔ قابل‌حمل، کل پوشه را با هم نگه دارید.

## License

مجوز چاره دسکتاپ توزیع پروژه را در مجموع در بر می‌گیرد و طبق شرایط آن استفادهٔ تجاری ممنوع است. استفادهٔ غیرتجاری، بررسی کد و مشارکت طبق شرایط مجوز مجاز است. به‌دلیل محدودیت استفادهٔ تجاری، این پروژه «دسترسی‌پذیر به کد منبع» است و مطابق تعریف رسمی، متن‌باز محسوب نمی‌شود. آثار اشخاص ثالث مجوزها و اجازه‌های قبلی خود را حفظ می‌کنند. [متن فارسی](LICENSE.fa.md) و [متن انگلیسی](LICENSE) نیز در دسترس‌اند.
