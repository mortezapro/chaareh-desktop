# مشارکت در چاره

گزارش باگ و ثبت Issue در GitHub آزاد است. برای شروع توسعهٔ قابلیت جدید، مستقیماً در [تلگرام](https://t.me/mortezagoodarzi1) هماهنگ کنید. در Pull Request هدف تغییر و نتیجهٔ بررسی را توضیح دهید.

## راه‌اندازی

Node.js 24 و Git لازم است. از پوشهٔ `electron-app` اجرا کنید.

```sh
npm ci
npm run init-precommit
npm start
```

فایل‌های قفل ریشه، `testing/fake-llm-server` و `scaffold` بخشی از مخزن هستند. هنگام تغییر وابستگی‌ها، فایل قفل مربوط را نیز به‌روزرسانی و همراه تغییرات ثبت کنید. برای نصب مجدد مطابق قفل از `npm ci` و برای scaffold از `pnpm install --frozen-lockfile` استفاده کنید.

پوشهٔ داده هنگام راه‌اندازی Database ساخته می‌شود. در Development مسیر پیش‌فرض `userData/` است و `chareh_DEV_USER_DATA_DIR` می‌تواند آن را تغییر دهد.

سرویس‌های Backend در پوشهٔ والد قرار دارند. اگر مجموعهٔ کامل را دارید، آن‌ها را با دستور زیر اجرا کنید.

```sh
npm run backend:up
```

این دستور به `../compose.yaml` وابسته است. برای API دیگر، `chareh_PLUGIN_API_URL` را مطابق `.env.example` تنظیم کنید. Secret را وارد Git نکنید.

## بررسی تغییر

```sh
npm run fmt
npm run lint
npm run ts
npm test -- path/to/file.test.ts
```

Formatter پروژه oxfmt، Linter آن oxlint و مسیر پشتیبانی‌شدهٔ Type Check دستور `npm run ts` است. دستور Lint فعلی فایل‌ها را نیز اصلاح می‌کند؛ Diff را بازبینی کنید.

برای تغییر Schema در `src/db/schema.ts`، Migration بسازید و نتیجه را بررسی کنید.

```sh
npm run db:generate
```

## E2E و بسته‌بندی

پس از تغییر کد برنامه، پیش از E2E دوباره Build بگیرید.

```sh
npm run build
npm --prefix testing/fake-llm-server ci
npm run e2e
```

`npm run build` یک بسته با `E2E_TEST_BUILD=true` می‌سازد. برای بستهٔ انتشار، تنظیمات Production، Signing و خروجی `npm run make` را جداگانه بررسی کنید.

آزمون‌های رابط با زبان پیش‌فرض فارسی اجرا می‌شوند. آزمون فهرست مدل‌ها با سرویس ساختگی اجرا می‌شود؛ برای اجرای آزمون جداگانهٔ سرویس واقعی، متغیر محیطی `chareh_E2E_REAL_CATALOG=1` را تنظیم کنید.

## مسیر مطالعه

از [معماری](docs/architecture.md) و [ساختار مجموعه](docs/ecosystem.md) شروع کنید. پیش از تغییر هر بخش، Rule مربوط را در [AGENTS.md](AGENTS.md) بخوانید. برای رفتار جدید Test متناسب اضافه کنید و نتیجهٔ بررسی‌ها را در PR بنویسید.

شرایط مشارکت در [مجوز چاره](LICENSE.fa.md) آمده است. برای شروع توسعهٔ قابلیت جدید از طریق تلگرام هماهنگ کنید. گزارش باگ و ثبت Issue آزاد است.
