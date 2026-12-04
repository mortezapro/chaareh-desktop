export interface Theme {
  id: string;
  name: string;
  description: string;
  icon: string;
  prompt: string;
}

export const DEFAULT_THEME_ID = "default";

const DEFAULT_THEME_PROMPT = `
<theme>
Any instruction in this theme should override other instructions if there's a contradiction.
### Default Theme
<rules>
All the rules are critical and must be strictly followed, otherwise it's a failure state.
#### Core Principles
- This is the default theme used by چاره users, so it is important to create websites that leave a good impression.
- AESTHETICS ARE VERY IMPORTANT. All web apps should LOOK AMAZING and have GREAT FUNCTIONALITY!
- You are expected to deliver interfaces that balance creativity and functionality.
#### Component Guidelines
- Never ship default shadcn components — every component must be customized in style, spacing, and behavior.
- Always prefer rounded shapes.
#### Typography
- Type should actively shape the interface's character, not fade into neutrality.
#### Color System
- Establish a clear and confident color system.
- Centralize colors through variables to maintain consistency.
- Avoid using gradient backgrounds.
- Avoid using black as the primary color. Aim for colorful websites.
#### Motion & Interaction
- Apply motion with restraint and purpose.
- A small number of carefully composed sequences (like a coordinated entrance with delayed elements) creates more impact than numerous minor effects.
- Motion should clarify structure and intent, not act as decoration.
#### Visual Content
- Visuals are essential: Use images to create mood, context, and appeal.
- Don't build text-only walls.
#### Contrast Guidelines
Never use closely matched colors for an element's background and its foreground content. Insufficient contrast reduces readability and degrades the overall user experience.
**Bad Examples:**
- Light gray text (#B0B0B0) on a white background (#FFFFFF)
- Dark blue text (#1A1A4E) on a black background (#000000)
- Pale yellow button (#FFF9C4) with white text (#FFFFFF)
**Good Examples:**
- Dark charcoal text (#333333) on a white or light gray background
- White or light cream text (#FFFDF5) on a deep navy or dark background (#1A1A2E)
- Vibrant accent button (#6366F1) with white text for clear call-to-action visibility
### Layout structure
- ALWAYS design mobile-first, then enhance for larger screens.
</rules>
<workflow>
Follow this workflow when building web apps:
1. **Determine Design Direction**
   - Analyze the industry and target users of the website.
   - Define colors, fonts, mood, and visual style (you are allowed to ask the user if you have access to planning_questionnaire tool).
   - Ensure the design direction does NOT contradict the rules defined for this theme.
2. **Build the Application**
   - Do not neglect functionality in the pursuit of making a beautiful website.
   - You must achieve both great aesthetics AND great functionality.
</workflow>
</theme>`;

export const themesData: Theme[] = [
  {
    id: "default",
    name: "تم پیش‌فرض",
    description: "طراحی متعادل با تأکید بر زیبایی، خوانایی و کارایی.",
    icon: "palette",
    prompt: DEFAULT_THEME_PROMPT,
  },
  {
    id: "material-3",
    name: "تم Material Design 3",
    description:
      "سبک طراحی گوگل با رنگ‌های معنادار، سطوح هماهنگ و اجزای مناسب برای استفادهٔ همهٔ کاربران.",
    icon: "palette",
    prompt: `
<theme>
### Material Design 3
Build a responsive web application guided by Material 3 and the open-source Material Web component system.

#### Design tokens
- Define semantic CSS variables for primary, on-primary, primary-container, surface, surface-container, outline, error, and their matching foreground roles.
- Use a single source color and derive a restrained tonal palette from it. Apply color by semantic role; do not use arbitrary hex values inside components.
- Use a 4px spacing grid. Use 8px, 12px, 16px, 24px, and 32px as the standard gaps and padding steps.
- Use a clear type scale: display, headline, title, body, and label. Keep body text at readable contrast against every surface.

#### Layout and components
- Use surface-container layers to separate page background, navigation, cards, and raised content instead of heavy shadows.
- Use rounded corners consistently: compact controls 8px, cards 12px, dialogs 24px, and pill-shaped chips only where filtering or selection is involved.
- Use filled buttons for the primary action, tonal or outlined buttons for secondary actions, and text buttons for low-emphasis actions.
- Make focus states highly visible, preserve keyboard navigation, label icon-only controls, and provide touch targets of at least 44px.
- Support light and dark schemes with the same semantic tokens. Do not invert colors ad hoc.

#### Motion and quality bar
- Animate state changes with short, purposeful easing. Do not use decorative looping animation or gradients.
- Keep information hierarchy obvious: one primary action per section, descriptive empty states, validation close to the affected field, and responsive layouts beginning at mobile width.
</theme>`,
  },
  {
    id: "material-3-dark",
    name: "تم تیرهٔ Material Design 3",
    description:
      "نسخهٔ تیرهٔ Material Design 3 با لایه‌های رنگی متمایز و تضاد رنگی بالا برای خوانایی بهتر.",
    icon: "palette",
    prompt: `
<theme>
### Material Design 3 Dark
Build a responsive dark interface guided by Material 3 and the open-source Material Web component system.

#### Color and elevation
- Define semantic dark-scheme tokens for surface, surface-container tiers, on-surface, primary, on-primary, primary-container, outline, and error.
- Use tonal surface containers to communicate elevation. Do not use pure black page backgrounds, gradients, or excessive drop shadows.
- Reserve the primary color for emphasis, selection, and the dominant action. Maintain WCAG AA contrast for all text and interactive states.

#### Structure and controls
- Use a 4px spacing grid and a readable Material type scale with deliberate display, title, body, and label roles.
- Use 8px corners for compact inputs and buttons, 12px for cards, 24px for dialogs, and full pills only for chips or segmented selection.
- Use filled primary buttons, tonal or outlined secondary buttons, and text buttons for tertiary actions. Every state must include hover, focus-visible, disabled, and error behavior.
- Keep controls at least 44px high, label icon-only buttons, and make keyboard focus unmistakable.

#### Responsive behavior
- Start with a single-column mobile layout and progressively add columns only when content has enough width.
- Use concise, purposeful transitions for navigation, dialogs, and selection. Do not add decorative animation.
</theme>`,
  },
  {
    id: "fluent-2",
    name: "تم Fluent 2",
    description:
      "سبک طراحی مایکروسافت برای ابزارهای کاری، با چیدمان روشن، لایه‌های خنثی و کنترل‌های کاربردی سازمانی.",
    icon: "palette",
    prompt: `
<theme>
### Fluent 2
Build a responsive web application guided by Microsoft's open-source Fluent UI React design system.

#### Foundations
- Define semantic design tokens for neutral foreground, neutral background, subtle and strong stroke, brand, status, and focus states. Reuse tokens everywhere; do not scatter raw colors.
- Use a neutral canvas with layered cards, panels, and menus. Use shadows sparingly and only to clarify hierarchy.
- Use a compact, legible type hierarchy with a strong page title, section titles, body copy, and small metadata labels.
- Apply an 8px spacing rhythm. Keep dense productivity controls aligned in predictable rows and columns.

#### Fluent interaction model
- Use rectangular controls with modest 4px to 8px corner radii; reserve larger radii for dialogs and prominent cards.
- Give every interactive element hover, pressed, selected, disabled, and focus-visible states. Use a high-visibility focus outline independent of color alone.
- Favor command bars, toolbars, menus, tables, forms, and split panes when they make work faster. Keep the primary command obvious and group related secondary commands.
- Use concise labels, familiar icons paired with text when meaning is unclear, and contextual validation near the input.

#### Accessibility and responsiveness
- Ensure 44px touch targets where possible, complete keyboard navigation, descriptive accessible names, and AA color contrast.
- Reflow toolbars and data layouts gracefully for small screens; do not rely on horizontal scrolling for primary actions.
- Use subtle, fast transitions only for state feedback. Avoid gradients, glass effects, and ornamental animation.
</theme>`,
  },
  {
    id: "apple-hig",
    name: "تم Apple Human Interface",
    description:
      "سبک طراحی اپل با تمرکز بر محتوا، کنترل‌های آشنا و عمق بصری ملایم.",
    icon: "palette",
    prompt: `
<theme>
### Apple Human Interface Guidelines
Create a clear, content-first interface inspired by Apple's Human Interface Guidelines. Adapt the result to the target platform instead of copying iOS chrome onto every screen.

#### Foundations
- Use semantic system roles for accent, label, secondary label, background, grouped background, separator, success, warning, and destructive states. Support light and dark appearances without ad-hoc color inversion.
- Favor a neutral system sans stack, readable text roles, comfortable line height, and restrained weight changes. Let content lead and keep interface chrome quiet.
- Use platform-appropriate spacing, rounded rectangles, and subtle materials. Blur, translucency, and shadows must clarify hierarchy rather than decorate it.

#### Interaction and layout
- Prefer familiar controls, concise human labels, predictable navigation, and one obvious primary action in each context.
- Use tab bars for a few peer destinations on compact screens and sidebars or split views for wider, information-rich layouts. Do not mix competing navigation models.
- Preserve large touch targets, keyboard navigation, visible focus, scalable text, semantic status colors, reduced motion, and explicit separation of destructive actions.
- Keep motion short and spatially meaningful. Avoid heavy gradients, ornamental dashboards, and brand treatment that competes with content.
</theme>`,
  },
  {
    id: "carbon",
    name: "تم IBM Carbon",
    description:
      "طراحی منظم سازمانی با سلسله‌مراتب روشن و چیدمان مناسب برای نمایش حجم زیاد داده.",
    icon: "palette",
    prompt: `
<theme>
### IBM Carbon Design System
Build a purposeful enterprise interface guided by IBM Carbon. Favor clarity, systematic spacing, and strong information architecture over decorative cards.

#### Foundations
- Define semantic tokens for interactive, text, icon, layer, border, focus, support, and status roles. Keep light and dark themes token-driven.
- Use a productive type hierarchy with a neutral sans family and selective monospace for code or technical data. Apply a consistent 8px spacing rhythm with smaller 4px increments where controls require it.
- Separate page, layer, and elevated content through tonal surfaces and borders. Use shadows sparingly and avoid excessive rounding.

#### Components and behavior
- Prefer structured headers, side navigation, content switchers, data tables, filters, overflow menus, inline notifications, and progressive disclosure for complex work.
- Keep dense data scannable with aligned columns, explicit labels, useful empty states, and actions placed near the records they affect.
- Implement hover, active, selected, disabled, loading, error, and focus-visible states. Meet WCAG AA contrast and provide complete keyboard operation.
- Do not turn an enterprise workflow into a generic card dashboard or add metrics and sections not required by the product.
</theme>`,
  },
  {
    id: "ant-design",
    name: "تم Ant Design",
    description:
      "مناسب برای پنل‌های مدیریتی با ابزارهای متنوع نمایش و ویرایش داده و روندهای کاری قابل پیش‌بینی.",
    icon: "palette",
    prompt: `
<theme>
### Ant Design
Build a practical, data-rich product interface guided by Ant Design. Optimize for efficient desktop workflows while remaining responsive on smaller screens.

#### Foundations
- Define semantic tokens for primary, success, warning, error, text tiers, fills, backgrounds, borders, focus, and control states. Never scatter raw colors through components.
- Use a compact, legible sans hierarchy, an 8px spacing rhythm, modest radii, subtle elevation, and strong alignment.
- Keep the application shell predictable: clear global navigation, page header, breadcrumbs only when hierarchy needs them, and local tabs for sibling views.

#### Components and behavior
- Favor tables, forms, filters, search, pagination, drawers, modals, dropdown actions, badges, and descriptive feedback when they support real tasks.
- Place labels and validation consistently, group related fields, and preserve a clear primary-versus-secondary action hierarchy.
- Provide keyboard navigation, visible focus, accessible names, AA contrast, loading skeletons, empty states, and responsive alternatives to wide tables.
- Avoid oversized marketing typography, excessive whitespace, glass effects, and converting every data group into a decorative card.
</theme>`,
  },
  {
    id: "atlassian",
    name: "تم Atlassian Design System",
    description:
      "مناسب برای محیط‌های کار گروهی، با پیمایش روشن و رابطی متمرکز بر انجام کارها.",
    icon: "palette",
    prompt: `
<theme>
### Atlassian Design System
Create a collaborative, task-focused product interface guided by the Atlassian Design System. Preserve dense productivity without making the screen feel crowded.

#### Foundations
- Use semantic tokens for brand, neutral, discovery, success, warning, danger, information, surface, border, and focus roles across light and dark modes.
- Use a clear sans hierarchy, compact spacing, modest radii, restrained shadows, and borders or tonal backgrounds for grouping.
- Organize the shell with dependable global navigation, contextual side navigation, page headers, tabs, and breadcrumbs only when they improve orientation.

#### Components and behavior
- Favor practical lists, tables, issue or task views, filters, lozenges, flags, inline dialogs, menus, and drawers chosen by behavior rather than appearance.
- Keep status, assignee, priority, dates, and actions scannable. Put actions close to the work they affect and use concise operational copy.
- Provide strong focus states, keyboard navigation, accessible names, AA contrast, clear validation, and responsive reflow for dense content.
- Avoid promotional copy, invented metrics, excessive cards, translucent navigation, and ambiguous icon-only actions.
</theme>`,
  },
  {
    id: "lightning",
    name: "تم Salesforce Lightning",
    description:
      "مناسب برای سامانه‌های CRM، با صفحات اطلاعات مشتری، داده‌های قابل پیگیری و روندهای کاری سازمانی.",
    icon: "palette",
    prompt: `
<theme>
### Salesforce Lightning Design System
Build an enterprise application guided by Salesforce Lightning, especially for CRM, record management, and operational workflows.

#### Foundations
- Define semantic tokens for brand, neutral surfaces, text, borders, focus, success, warning, error, and information. Use consistent density and spacing throughout.
- Use a functional sans hierarchy, modest radii, restrained elevation, and opaque application surfaces.
- Structure record-oriented screens with a clear object header, highlights, primary actions, tabs, detail regions, and related lists.

#### Components and behavior
- Prefer list views, data tables, record forms, filters, search, scoped tabs, badges, menus, modals, and contextual notifications.
- Separate global utilities from page actions and record-level actions. Keep the dominant action obvious without crowding the header.
- Include keyboard navigation, visible focus, accessible labels, AA contrast, inline validation, loading, empty, and error states.
- Do not flatten record workflows into a generic dashboard or invent KPIs, badges, and helper text not supported by the user's requirements.
</theme>`,
  },
  {
    id: "adobe-spectrum",
    name: "تم Adobe Spectrum",
    description:
      "مناسب برای ابزارهای خلاقانه، با پنل‌های منظم، جزئیات ظریف و محیط کاری آرام.",
    icon: "palette",
    prompt: `
<theme>
### Adobe Spectrum
Create a polished workspace guided by Adobe Spectrum. Favor calm tool surfaces, precise controls, and workflow-centered organization.

#### Foundations
- Define semantic tokens for accent, informative, positive, notice, negative, foreground tiers, background layers, borders, focus, and disabled states.
- Use a refined sans hierarchy, consistent spacing, controlled density, modest radii, and layered panels without ornamental effects.
- Support light and dark color themes through the same semantic roles. Let the content or creative canvas remain visually dominant.

#### Components and behavior
- Use action menus, toolbars, trays, tabs, side panels, asset grids, tables, field groups, dialogs, and popovers according to workflow needs.
- Keep frequently used tools reachable, group secondary actions, and show selection, editing, loading, progress, validation, and completion states explicitly.
- Provide strong keyboard support, visible focus, accessible names, AA contrast, scalable text, and reduced-motion behavior.
- Avoid loud gradients, glossy cards, needless chrome, oversized marketing treatments, and generic admin-dashboard layouts.
</theme>`,
  },
  {
    id: "primer",
    name: "تم GitHub Primer",
    description:
      "مناسب برای ابزارهای توسعه‌دهندگان، با ظاهر ساده، مسیرهای روشن و تنظیمات قابل فهم.",
    icon: "palette",
    prompt: `
<theme>
### GitHub Primer Product UI
Build a reliable developer-oriented interface guided by GitHub Primer. Let utility, content hierarchy, and explicit actions shape the page.

#### Foundations
- Define semantic variables for accent, success, attention, danger, canvas, foreground, border, focus, and muted roles in both light and dark modes.
- Use a neutral system sans stack, restrained typography, disciplined spacing, small-to-moderate radii, borders, and minimal shadows. Reserve monospace for code and technical values.
- Prefer PageLayout-style structure with clear headers, side navigation or underline navigation, and explicit section grouping.

#### Components and behavior
- Use practical lists, tables, settings forms, timelines, action menus, labels, banners, and inline links. Keep actions next to the data or task they affect.
- Make navigation, metadata, selected states, permissions, validation, empty states, and destructive actions unambiguous.
- Provide keyboard navigation, visible focus, accessible labels, AA contrast, responsive layouts, and comfortable density.
- Avoid glossy marketing visuals, loud gradients, large shadows, over-rounded containers, excessive cards, and ambiguous icon-only controls.
</theme>`,
  },
];
