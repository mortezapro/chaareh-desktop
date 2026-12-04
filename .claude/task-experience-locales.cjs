const fs = require("node:fs");
const path = require("node:path");
const en = {
  title: "Task progress and controls",
  ready: "Ready",
  unknown: "Unknown",
  memory: "Project memory",
  operations: "{{count}} operations confirmed",
  lastConfirmed: "Last confirmed activity:",
  phases: {
    preparing: "Preparing project context",
    approval: "Waiting for cost approval",
    queued: "Waiting for the model",
    generating: "Generating a response",
    editing: "Applying changes",
    checking: "Running checks",
    reading: "Inspecting project evidence",
    reconnecting: "Reconnecting to the saved run",
    budget_paused: "Paused at the spending cap",
    stalled: "Paused after repeated operations",
    interrupted: "Task interrupted",
    finished: "Execution finished",
  },
  strategyChange:
    "The same operation produced the same result repeatedly. The agent has been instructed to inspect new evidence and change its approach.",
  uncertainTool:
    "An interrupted operation may already have taken effect. It will not be repeated automatically. Inspect the project before continuing.",
  approvalHelp:
    "Review this request’s estimate before execution. Estimates and reservations are not final charges; reasoning contributes to output usage.",
  funding: "Funding",
  team: "Team account",
  personal: "Personal account",
  estimate: "Estimated credits",
  cap: "Spending cap (credits)",
  available: "Authorized credits",
  tokenAllowance:
    "This request uses the selected token allowance. Credit caps do not apply.",
  approve: "Approve and run",
  cancel: "Cancel",
  spent: "Confirmed cost",
  reserved: "Reserved",
  capInvalid: "Enter a positive whole number of credits (up to 12 digits).",
  increaseCap: "Increase run cap",
  saveCap: "Set next task cap",
  budgetHelp:
    "Increase the cap here to continue with the original wallet, or stop. Resume deadline:",
  recoveryHelp:
    "Resume in this chat using the saved run and confirmed tool results. Tools requiring this desktop need it to stay open. Uncertain operations require inspection.",
  resume: "Resume task",
  resumePrompt:
    "Continue the interrupted task from its current project state. Preserve existing changes, inspect any uncertain operations before acting, and do not repeat confirmed side effects.",
  stop: "Stop task",
  memoryHelp:
    "Decisions are shared across this project’s chats and survive compaction. Your latest explicit request takes precedence. Ask in chat to correct or replace a decision.",
  noMemory: "No project decisions saved yet.",
  source: "Chat {{chat}}, message {{message}}",
  forget: "Forget decision",
  categories: {
    requirement: "Requirement",
    architecture: "Architecture",
    design: "Design",
    constraint: "Constraint",
    open_question: "Open question",
  },
  attachmentUnsupported:
    "DeepSeek Pro reads text and source files. Convert images, PDF, Office, audio or video references to text, choose a compatible model, or attach them as project assets. Assets are copied, not interpreted.",
  attachmentHelp:
    "Text and source files can be read. Project assets can be copied into the app; DeepSeek Pro cannot interpret images or other binary content.",
};
const fa = {
  title: "پیشرفت و کنترل اجرای درخواست",
  ready: "آماده",
  unknown: "نامشخص",
  memory: "حافظهٔ پروژه",
  operations: "{{count}} عملیات تأییدشده",
  lastConfirmed: "آخرین فعالیت تأییدشده:",
  phases: {
    preparing: "آماده‌سازی اطلاعات پروژه",
    approval: "در انتظار تأیید هزینه",
    queued: "در انتظار مدل",
    generating: "در حال تولید پاسخ",
    editing: "در حال اعمال تغییرات",
    checking: "در حال اجرای بررسی‌ها",
    reading: "در حال بررسی شواهد پروژه",
    reconnecting: "اتصال دوباره به اجرای ذخیره‌شده",
    budget_paused: "توقف در سقف هزینه",
    stalled: "توقف به‌دلیل تکرار بی‌نتیجه",
    interrupted: "اجرای درخواست قطع شد",
    finished: "اجرای درخواست پایان یافت",
  },
  strategyChange:
    "یک عملیات با نتیجهٔ یکسان تکرار شده است. از عامل خواسته شده شواهد تازه را بررسی و روش خود را تغییر دهد.",
  uncertainTool:
    "ممکن است عملیات قطع‌شده قبلاً اثر خود را گذاشته باشد. این عملیات خودکار تکرار نمی‌شود؛ پیش از ادامه وضعیت پروژه را بررسی کنید.",
  approvalHelp:
    "پیش از اجرا، برآورد این درخواست را بررسی کنید. برآورد و رزرو، هزینهٔ قطعی نیستند؛ استدلال مدل بخشی از مصرف خروجی است.",
  funding: "منبع پرداخت",
  team: "حساب تیم",
  personal: "حساب شخصی",
  estimate: "اعتبار تخمینی",
  cap: "سقف هزینه (اعتبار)",
  available: "اعتبار مجاز",
  tokenAllowance:
    "این درخواست از سهم توکن انتخاب‌شده استفاده می‌کند؛ سقف اعتباری برای آن اعمال نمی‌شود.",
  approve: "تأیید و اجرا",
  cancel: "لغو",
  spent: "هزینهٔ تأییدشده",
  reserved: "رزرو",
  capInvalid: "یک عدد صحیح مثبت برای اعتبار وارد کنید (حداکثر ۱۲ رقم).",
  increaseCap: "افزایش سقف این اجرا",
  saveCap: "تنظیم سقف درخواست بعدی",
  budgetHelp:
    "برای ادامه با همان حساب، سقف را اینجا افزایش دهید یا اجرا را متوقف کنید. مهلت ادامه:",
  recoveryHelp:
    "با اجرای ذخیره‌شده و نتایج تأییدشدهٔ ابزارها در همین گفت‌وگو ادامه دهید. برای ابزارهای محلی، برنامه باید باز بماند. عملیات نامطمئن نیاز به بررسی دارد.",
  resume: "ادامهٔ درخواست",
  resumePrompt:
    "درخواست قطع‌شده را از وضعیت فعلی پروژه ادامه بده. تغییرات موجود را حفظ کن، عملیات نامطمئن را پیش از اقدام بررسی کن و اثرات تأییدشده را دوباره تکرار نکن.",
  stop: "توقف اجرا",
  memoryHelp:
    "تصمیمات در گفت‌وگوهای این پروژه مشترک‌اند و پس از فشرده‌سازی باقی می‌مانند. درخواست صریح و جدید شما اولویت دارد. برای اصلاح یا جایگزینی یک تصمیم، در گفت‌وگو بنویسید.",
  noMemory: "هنوز تصمیمی برای پروژه ذخیره نشده است.",
  source: "گفت‌وگوی {{chat}}، پیام {{message}}",
  forget: "حذف از حافظه",
  categories: {
    requirement: "نیازمندی",
    architecture: "معماری",
    design: "طراحی",
    constraint: "محدودیت",
    open_question: "پرسش باز",
  },
  attachmentUnsupported:
    "مدل DeepSeek Pro متن و کد را می‌خواند. تصویر، PDF، فایل آفیس، صدا یا ویدئو را به متن تبدیل کنید، مدل سازگار انتخاب کنید یا به‌عنوان فایل پروژه پیوست کنید. فایل پروژه کپی می‌شود و محتوای آن تفسیر نمی‌شود.",
  attachmentHelp:
    "متن و کد قابل خواندن‌اند. فایل‌های پروژه قابل کپی هستند؛ DeepSeek Pro محتوای تصویر یا فایل‌های دودویی را تفسیر نمی‌کند.",
};
const localized = {
  es: {
    title: "Progreso y controles de la tarea",
    ready: "Listo",
    unknown: "Desconocido",
    memory: "Memoria del proyecto",
    operations: "{{count}} operaciones confirmadas",
    lastConfirmed: "Última actividad confirmada:",
    phases: {
      preparing: "Preparando el contexto del proyecto",
      approval: "Esperando aprobación del coste",
      queued: "Esperando al modelo",
      generating: "Generando una respuesta",
      editing: "Aplicando cambios",
      checking: "Ejecutando comprobaciones",
      reading: "Examinando el proyecto",
      reconnecting: "Reconectando con la ejecución guardada",
      budget_paused: "Pausa por límite de gasto",
      stalled: "Pausa por operaciones repetidas",
      interrupted: "Tarea interrumpida",
      finished: "Ejecución finalizada",
    },
    strategyChange:
      "La misma operación ha producido el mismo resultado varias veces. Se ha indicado al agente que examine nuevas pruebas y cambie de estrategia.",
    uncertainTool:
      "Una operación interrumpida puede haber surtido efecto. No se repetirá automáticamente. Revisa el proyecto antes de continuar.",
    approvalHelp:
      "Revisa la estimación antes de ejecutar. Las estimaciones y reservas no son cargos definitivos; el razonamiento forma parte del uso de salida.",
    funding: "Financiación",
    team: "Cuenta del equipo",
    personal: "Cuenta personal",
    estimate: "Créditos estimados",
    cap: "Límite de gasto (créditos)",
    available: "Créditos autorizados",
    tokenAllowance:
      "Esta solicitud usa la asignación de tokens seleccionada. Los límites de créditos no se aplican.",
    approve: "Aprobar y ejecutar",
    cancel: "Cancelar",
    spent: "Coste confirmado",
    reserved: "Reservado",
    capInvalid:
      "Introduce un número entero positivo de créditos (hasta 12 dígitos).",
    increaseCap: "Aumentar el límite",
    saveCap: "Límite de la próxima tarea",
    budgetHelp:
      "Aumenta el límite aquí para continuar con la misma cartera o detén la tarea. Fecha límite:",
    recoveryHelp:
      "Continúa en este chat con la ejecución guardada y los resultados confirmados. Mantén abierta esta aplicación para usar sus herramientas locales. Las operaciones inciertas deben revisarse.",
    resume: "Reanudar tarea",
    resumePrompt:
      "Continúa la tarea interrumpida desde el estado actual del proyecto. Conserva los cambios existentes, revisa las operaciones inciertas y no repitas efectos ya confirmados.",
    stop: "Detener tarea",
    memoryHelp:
      "Las decisiones se comparten entre los chats del proyecto y sobreviven a la compactación. Tu última solicitud explícita tiene prioridad. Pide en el chat que se corrija o sustituya una decisión.",
    noMemory: "Todavía no hay decisiones guardadas.",
    source: "Chat {{chat}}, mensaje {{message}}",
    forget: "Olvidar decisión",
    categories: {
      requirement: "Requisito",
      architecture: "Arquitectura",
      design: "Diseño",
      constraint: "Restricción",
      open_question: "Pregunta abierta",
    },
    attachmentUnsupported:
      "DeepSeek Pro lee texto y código. Convierte imágenes, PDF, documentos de Office, audio o vídeo a texto, elige un modelo compatible o adjúntalos como archivos del proyecto. Estos archivos se copian sin interpretar su contenido.",
    attachmentHelp:
      "El texto y el código se pueden leer. Los archivos del proyecto se pueden copiar; DeepSeek Pro no interpreta imágenes ni otros contenidos binarios.",
  },
  "pt-BR": {
    title: "Progresso e controles da tarefa",
    ready: "Pronto",
    unknown: "Desconhecido",
    memory: "Memória do projeto",
    operations: "{{count}} operações confirmadas",
    lastConfirmed: "Última atividade confirmada:",
    phases: {
      preparing: "Preparando o contexto do projeto",
      approval: "Aguardando aprovação do custo",
      queued: "Aguardando o modelo",
      generating: "Gerando uma resposta",
      editing: "Aplicando alterações",
      checking: "Executando verificações",
      reading: "Examinando o projeto",
      reconnecting: "Reconectando à execução salva",
      budget_paused: "Pausa no limite de gastos",
      stalled: "Pausa por operações repetidas",
      interrupted: "Tarefa interrompida",
      finished: "Execução finalizada",
    },
    strategyChange:
      "A mesma operação produziu o mesmo resultado várias vezes. O agente foi orientado a examinar novas evidências e mudar de estratégia.",
    uncertainTool:
      "Uma operação interrompida pode já ter surtido efeito. Ela não será repetida automaticamente. Revise o projeto antes de continuar.",
    approvalHelp:
      "Revise a estimativa antes de executar. Estimativas e reservas não são cobranças finais; o raciocínio faz parte do uso de saída.",
    funding: "Pagamento",
    team: "Conta da equipe",
    personal: "Conta pessoal",
    estimate: "Créditos estimados",
    cap: "Limite de gastos (créditos)",
    available: "Créditos autorizados",
    tokenAllowance:
      "Esta solicitação usa a cota de tokens selecionada. Limites de créditos não se aplicam.",
    approve: "Aprovar e executar",
    cancel: "Cancelar",
    spent: "Custo confirmado",
    reserved: "Reservado",
    capInvalid:
      "Informe um número inteiro positivo de créditos (até 12 dígitos).",
    increaseCap: "Aumentar limite",
    saveCap: "Limite da próxima tarefa",
    budgetHelp:
      "Aumente o limite aqui para continuar com a mesma carteira ou pare a tarefa. Prazo para retomar:",
    recoveryHelp:
      "Retome neste chat usando a execução salva e os resultados confirmados. Mantenha este aplicativo aberto para usar ferramentas locais. Operações incertas exigem revisão.",
    resume: "Retomar tarefa",
    resumePrompt:
      "Continue a tarefa interrompida a partir do estado atual do projeto. Preserve as alterações, examine operações incertas e não repita efeitos já confirmados.",
    stop: "Parar tarefa",
    memoryHelp:
      "As decisões são compartilhadas entre os chats do projeto e permanecem após a compactação. Sua solicitação explícita mais recente tem prioridade. Peça no chat para corrigir ou substituir uma decisão.",
    noMemory: "Nenhuma decisão salva ainda.",
    source: "Chat {{chat}}, mensagem {{message}}",
    forget: "Esquecer decisão",
    categories: {
      requirement: "Requisito",
      architecture: "Arquitetura",
      design: "Design",
      constraint: "Restrição",
      open_question: "Questão em aberto",
    },
    attachmentUnsupported:
      "O DeepSeek Pro lê texto e código. Converta imagens, PDF, documentos do Office, áudio ou vídeo em texto, escolha um modelo compatível ou anexe como arquivos do projeto. Esses arquivos são copiados sem interpretar o conteúdo.",
    attachmentHelp:
      "Texto e código podem ser lidos. Arquivos do projeto podem ser copiados; o DeepSeek Pro não interpreta imagens ou outros conteúdos binários.",
  },
  ko: {
    title: "작업 진행 상황 및 제어",
    ready: "준비됨",
    unknown: "알 수 없음",
    memory: "프로젝트 메모리",
    operations: "확인된 작업 {{count}}개",
    lastConfirmed: "마지막으로 확인된 활동:",
    phases: {
      preparing: "프로젝트 컨텍스트 준비 중",
      approval: "비용 승인 대기 중",
      queued: "모델 대기 중",
      generating: "응답 생성 중",
      editing: "변경 사항 적용 중",
      checking: "검사 실행 중",
      reading: "프로젝트 근거 확인 중",
      reconnecting: "저장된 실행에 다시 연결 중",
      budget_paused: "지출 한도에 도달하여 일시 중지됨",
      stalled: "반복 작업으로 일시 중지됨",
      interrupted: "작업이 중단됨",
      finished: "실행 완료",
    },
    strategyChange:
      "동일한 작업에서 동일한 결과가 반복되었습니다. 에이전트에게 새로운 근거를 확인하고 접근 방식을 바꾸도록 지시했습니다.",
    uncertainTool:
      "중단된 작업이 이미 적용되었을 수 있습니다. 자동으로 반복하지 않습니다. 계속하기 전에 프로젝트를 확인하세요.",
    approvalHelp:
      "실행 전에 예상 비용을 확인하세요. 예상 비용과 예약 금액은 최종 청구액이 아니며, 추론은 출력 사용량에 포함됩니다.",
    funding: "결제 수단",
    team: "팀 계정",
    personal: "개인 계정",
    estimate: "예상 크레딧",
    cap: "지출 한도(크레딧)",
    available: "사용이 허용된 크레딧",
    tokenAllowance:
      "선택한 토큰 할당량을 사용합니다. 크레딧 한도는 적용되지 않습니다.",
    approve: "승인 후 실행",
    cancel: "취소",
    spent: "확인된 비용",
    reserved: "예약됨",
    capInvalid: "양의 정수 크레딧을 입력하세요(최대 12자리).",
    increaseCap: "실행 한도 늘리기",
    saveCap: "다음 작업 한도 설정",
    budgetHelp:
      "동일한 지갑으로 계속하려면 여기서 한도를 늘리거나 작업을 중지하세요. 재개 기한:",
    recoveryHelp:
      "저장된 실행과 확인된 도구 결과를 사용하여 이 채팅에서 재개합니다. 로컬 도구를 사용하려면 앱을 열어 두세요. 결과가 불확실한 작업은 확인이 필요합니다.",
    resume: "작업 재개",
    resumePrompt:
      "현재 프로젝트 상태에서 중단된 작업을 계속하세요. 기존 변경 사항을 보존하고, 불확실한 작업을 먼저 확인하며, 확인된 부수 효과를 반복하지 마세요.",
    stop: "작업 중지",
    memoryHelp:
      "결정 사항은 프로젝트의 채팅 간에 공유되며 컨텍스트 압축 후에도 유지됩니다. 사용자의 최신 명시적 요청이 우선합니다. 수정하거나 대체하려면 채팅에서 요청하세요.",
    noMemory: "저장된 프로젝트 결정이 없습니다.",
    source: "채팅 {{chat}}, 메시지 {{message}}",
    forget: "결정 삭제",
    categories: {
      requirement: "요구 사항",
      architecture: "아키텍처",
      design: "디자인",
      constraint: "제약 조건",
      open_question: "미해결 질문",
    },
    attachmentUnsupported:
      "DeepSeek Pro는 텍스트와 소스 코드를 읽습니다. 이미지, PDF, Office 문서, 오디오 또는 동영상을 텍스트로 변환하거나, 호환 모델을 선택하거나, 프로젝트 파일로 첨부하세요. 프로젝트 파일은 내용을 해석하지 않고 복사합니다.",
    attachmentHelp:
      "텍스트와 소스 파일을 읽을 수 있습니다. 프로젝트 파일을 앱에 복사할 수 있지만 DeepSeek Pro는 이미지나 다른 바이너리 내용을 해석하지 못합니다.",
  },
  "zh-CN": {
    title: "任务进度和控制",
    ready: "就绪",
    unknown: "未知",
    memory: "项目记忆",
    operations: "已确认 {{count}} 项操作",
    lastConfirmed: "最近确认的活动：",
    phases: {
      preparing: "正在准备项目上下文",
      approval: "等待费用批准",
      queued: "等待模型",
      generating: "正在生成回复",
      editing: "正在应用更改",
      checking: "正在运行检查",
      reading: "正在检查项目依据",
      reconnecting: "正在重新连接已保存的任务",
      budget_paused: "达到支出上限，已暂停",
      stalled: "因操作重复而暂停",
      interrupted: "任务已中断",
      finished: "执行已结束",
    },
    strategyChange:
      "相同操作多次产生相同结果。已要求代理检查新的依据并改变方法。",
    uncertainTool: "中断的操作可能已经生效，不会自动重复。请先检查项目再继续。",
    approvalHelp:
      "执行前请查看本次请求的估算。估算和预留金额并非最终费用；推理计入输出用量。",
    funding: "付款来源",
    team: "团队账户",
    personal: "个人账户",
    estimate: "预计积分",
    cap: "支出上限（积分）",
    available: "授权积分",
    tokenAllowance: "本次请求使用选定的 token 配额，不适用积分上限。",
    approve: "批准并执行",
    cancel: "取消",
    spent: "已确认费用",
    reserved: "已预留",
    capInvalid: "请输入正整数积分（最多 12 位）。",
    increaseCap: "提高本次执行上限",
    saveCap: "设置下次任务上限",
    budgetHelp: "在此提高上限以使用原钱包继续，或停止任务。恢复截止时间：",
    recoveryHelp:
      "使用已保存的执行和已确认的工具结果在此聊天中恢复。本地工具需要此应用保持打开。不确定的操作需要先检查。",
    resume: "恢复任务",
    resumePrompt:
      "从项目当前状态继续中断的任务。保留已有更改，先检查不确定的操作，不要重复已确认的副作用。",
    stop: "停止任务",
    memoryHelp:
      "决策在此项目的聊天间共享，并在上下文压缩后保留。你的最新明确请求优先。如需修改或替换决策，请在聊天中说明。",
    noMemory: "尚未保存项目决策。",
    source: "聊天 {{chat}}，消息 {{message}}",
    forget: "忘记此决策",
    categories: {
      requirement: "需求",
      architecture: "架构",
      design: "设计",
      constraint: "约束",
      open_question: "待解决问题",
    },
    attachmentUnsupported:
      "DeepSeek Pro 可读取文本和源代码。请将图片、PDF、Office 文档、音频或视频转换为文本，选择兼容模型，或作为项目资源附加。项目资源仅被复制，不会解析其内容。",
    attachmentHelp:
      "可读取文本和源代码，也可将项目资源复制到应用中；DeepSeek Pro 无法解析图片或其他二进制内容。",
  },
};
for (const locale of ["en", "fa", "es", "ko", "pt-BR", "zh-CN"]) {
  const file = path.join("src", "i18n", "locales", locale, "chat.json");
  const value = JSON.parse(fs.readFileSync(file, "utf8"));
  value.taskExperience =
    locale === "fa" ? fa : locale === "en" ? en : localized[locale];
  value.taskExperience.additionalRun = {
    en: "Additional model run",
    fa: "اجرای کمکی مدل",
    es: "Ejecución adicional del modelo",
    ko: "추가 모델 실행",
    "pt-BR": "Execução adicional do modelo",
    "zh-CN": "辅助模型执行",
  }[locale];
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
}
