# pbh-site

وب‌سایت شخصی و برند **pbh** (پوریا باقرزاده). Astro، کاملاً استاتیک، فارسی و راست‌به‌چپ، ریسپانسیو، تم روشن/تیره.
بر پایهٔ قالب [AstroWind](https://github.com/onwidget/astrowind) (MIT؛ `LICENSE.md` را نگه دارید).

## اجرا

نیازمند Node `>=22.23.4` (`.nvmrc`).

```bash
npm install
npm run dev          # توسعه
npm run build        # ساخت dist/
npm run check        # astro check
npm run test         # همهٔ تست‌ها (Chromium لازم است: npx playwright install chromium)
npm run test:unit    # فقط تست‌های سریع بدون مرورگر
npm run prompts      # ساخت قالب پرامپت‌های AI در docs/templates/prompts.txt
npm run new:page -- market-analysis "تحلیل بازار"
```

برای ورود به `/admin/` روی کامپیوتر: `.env.example` را به `.env` کپی کنید و شماره و رمز را بنویسید (`.env` روی GitHub نمی‌رود).
بخش‌های بدون محتوا و راهنمای برند فقط در `npm run dev` دیده می‌شوند و در سایت منتشرشده نیستند.
وقتی `npm run dev` اجراست و در `/admin/` هستید، دکمهٔ «ذخیره در پروژه (روی این کامپیوتر)» مقاله، پروژه یا مسیر را مستقیم در `src/content/` می‌نویسد؛ بعد فقط Commit و Push کنید.

## کجا چه چیزی را ویرایش کنم

فقط این دو پوشه را دستی ویرایش می‌کنید. هر مقاله و هر پروژه **یک پوشهٔ خودش** دارد و هرچه به آن مربوط است (متن، تصویر، فایل بازی) داخل همان پوشه است.

```
src/content/                      ← آنچه می‌نویسید
  articles/<slug>/index.md        متن مقاله؛ تصویرها و cover.* کنار همین فایل
  projects/<slug>/project.yaml    مشخصات پروژه؛ کنارش cover.* و پوشهٔ play/ (فایل‌های اجرایی)
  roadmaps/<slug>.yaml            مسیرهای یادگیری
  pages/<slug>.mdx                صفحه‌های ساده
  graph.yaml                      گره و یال دستی نقشهٔ ارتباط‌ها (اختیاری)

src/config/                       ← آنچه تنظیم می‌کنید
  site.ts        نام، ایمیل‌ها، شبکه‌های اجتماعی، تحصیلات
  sections.ts    ثبت بخش‌ها (منو، کارت‌ها، فوتر، sitemap)
  navigation.ts  منو و فوتر
  site.yaml      دامنه، زبان، سئوی پیش‌فرض
  tokens.json    رنگ‌های برند (npm run tokens)
```

آدرس‌های عمومی همان قبلی‌اند: `/articles/<slug>/…`، `/play/<slug>/`، `/covers/<slug>.png`.

## بقیهٔ پروژه (کد؛ دستی ویرایش نکنید)

```
src/pages  src/components  src/layouts   صفحه‌ها و رابط
src/lib                                  منطق مشترک (سئو، گراف، آدرس‌ها)
src/client                               JS مرورگر (گراف)
dashboard/                               داشبورد (Studio) به‌صورت افزونه: صفحهٔ /admin/، کد مرورگر و ذخیرهٔ محلی؛ با پاک‌کردن پوشه و یک خط در astro.config.ts حذف می‌شود
src/integrations                         افزونه‌های Astro (config سایت، سرو فایل‌های کنار محتوا)
scripts  tests                           ابزارها و تست‌ها
docs                                     راهنماها، PUBLISH (DNS و انتشار)، HANDOFF و CHANGELOG (روی GitHub نمی‌رود)
```

## سئو و هوش مصنوعی (خودکار)

سایت `/llms.txt`، `/llms-full.txt`، `/llms-articles.json`، `/sitemap-index.xml` (با تاریخ واقعی محتوا) و `/robots.txt` را خودش می‌سازد؛ فقط محتوای منتشرشده در آن‌هاست. در مقاله‌ها جعبه‌های راهنما با `:::summary`، `:::info`، `:::warning` و `:::code` نوشته می‌شوند (راهنمای کامل: `docs/GUIDE.md`).

## داشبورد (Studio)

داشبورد در `/admin/` یک افزونهٔ مستقل در پوشهٔ `dashboard/` است (حذف: پوشه را پاک کنید و `dashboard()` را از `astro.config.ts` بردارید).

- **ورود در انتشار:** شماره و رمز؛ بار اول نام مخزن (`مالک/نام`) و توکن GitHub هم گرفته می‌شود. توکن با رمز شما رمز و فقط روی همین دستگاه ذخیره می‌شود.
- **در `npm run dev`:** ورودی نیست و «ذخیره در پروژه» فعال است.
- **نوار کناری:** خانه، نوشتن مقاله (قالب‌های آماده، پیشنهاد توضیح و برچسب، گام‌ها)، افزودن پروژه، مسیرها، کتابخانهٔ AI، Agent (قفل تا ۳ مقالهٔ منتشرشدهٔ خودتان) و تنظیمات.
- **کلید AI (BYOK):** در «تنظیمات»؛ رمزشده روی همین دستگاه می‌ماند و با «پاک کردن کلید» حذف می‌شود. استفاده از آن کار Agent است (مرحلهٔ بعدی).
