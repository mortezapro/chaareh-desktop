import { CreditCard, Settings2, UserRound } from "lucide-react";

export const accountSections = [
  {
    id: "profile",
    title: "پروفایل من",
    description: "اطلاعات شخصی و تصویر پروفایل شما",
    icon: UserRound,
  },
  {
    id: "billing",
    title: "اشتراک و اعتبار",
    description: "نمای کلی اشتراک، اعتبار و پرداخت‌ها",
    icon: CreditCard,
  },
  {
    id: "settings",
    title: "تنظیمات حساب",
    description: "ترجیحات و تنظیمات حساب کاربری شما",
    icon: Settings2,
  },
] as const;
