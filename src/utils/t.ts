
export const t = {
  project_roles: 'Роли в проекте',
  specify_role_and_surname: 'Укажите хотя бы одну роль и фамилию.',
  // Добавить
  add: 'Добавить',
  // Фамилия
  surname: 'Фамилия',
  // Роль
  role: 'Роль',
  // Документ
  document: 'Документ',
  // Обозначение
  designation: 'Обозначение',
  // Наименование документа
  document_name: 'Наименование документа',
  // Версия
  // version: 'Версия',
  // Номер последнего изменения
  last_change_number: 'Номер последнего изменения (версия)',
  // Алгоритм расчета контрольной суммы
  checksum_calculation_algorithm: 'Алгоритмы расчета контрольной суммы',
  // Регистр CRC32: в ИУЛ — заглавные, в заключении экспертизы — строчные
  crc32_lower_case: 'CRC32 строчными буквами, как в заключении экспертизы',
  // Файл
  files: 'Файлы',
  // Информационно-удостоверяющий лист
  assurance_sheet: 'Информационно-удостоверяющий лист',
  u_l: 'УЛ',
  // Наименование файла
  file_name: 'Наименование файла',
  // Дата и время последнего изменения файла
  last_modified: 'Дата и время последнего изменения файла',
  // Размер файла, байт
  file_size: 'Размер файла, байт',
  // Значение контрольной суммы
  checksum_value: 'Значение контрольной суммы',
  // Характер работы
  work_type: 'Характер работы',
  // ФИО
  full_name: 'ФИО',
  // Подпись
  signature: 'Подпись',
  // Дата подписания
  signing_date: 'Дата подписания',
  // Наименование изделия, наименование документа
  product_name: 'Наименование документа',
  // Наименование объекта
  object_name: 'Наименование объекта',
  // Обозначение документа
  document_designation: 'Обозначение документа',
  // № п/п
  serial_number: '№ п/п',
  // Конструктор информационно-удостоверяющих листов для экспертизы. [GXT]
  title: 'Конструктор информационно-удостоверяющих листов для экспертизы.',
  // Печать
  print: 'Печать',
  // Скачать ИУЛ
  download_assurance_sheet: 'Скачать ИУЛ',
  // ИУЛ
  iul: 'ИУЛ',
  // Передпросмотр
  preview: 'Передпросмотр',
  // Роль_ Выполнил
  role_creator: 'Выполнил',
  // Роль_ ГИП
  role_gip: 'ГИП',
  // Роль_ ГАП
  role_gap: 'ГАП',
  // Роль_ Ген.директор
  role_general_director: 'Ген.директор',
  // Роль_ Гл.инженер
  role_chief_engineer: 'Гл.инженер',
  // Роль_ Научный контроль
  role_scientific_control: 'Н.контроль',
  // Роль_ Разработал
  role_developer: 'Разработал',
  // Роль_ Проверил
  role_verifier: 'Проверил',
  // Роль_ Составил
  role_composer: 'Составил',
  // Лист
  sheet: 'Лист',
  // Листов
  sheets: 'Листов',
  // Hasing files:
  hashing_files: 'Хеширование файлов',
  footer: `© Канунников Александр, ${new Date().getFullYear()}`,
  footer_title: 'Программные решения для вашего бизнеса',
  specify_files: 'Можно выбрать один или несколько файлов',
  storage_write_failed:
    'Не удалось сохранить данные формы в браузере: хранилище переполнено или запрещено. После перезагрузки страницы введённые значения могут пропасть.',
  // Выбор папки целиком (webkitdirectory)
  specify_folder: 'Или папку целиком, со вложенными папками',
  // Зона перетаскивания
  drop_zone: 'Перетащите сюда файлы или папки пакета',
  drop_zone_active: 'Отпустите, чтобы добавить',
  // Ошибка обхода папки
  files_not_read: 'Не удалось прочитать',
  // PWA (задача 0.6): обновление и работа без сети
  pwa_update_available: 'Доступна новая версия приложения.',
  pwa_update_now: 'Обновить',
  pwa_update_later: 'Позже',
  pwa_offline_ready:
    'Приложение сохранено в браузере и дальше откроется без интернета.',
  pwa_close: 'Закрыть',
  // Проверка пакета (задача 1.1)
  package_check: 'Проверка пакета',
  package_check_run: 'Проверить пакет',
  package_check_running: 'Проверяем…',
  package_check_profile: 'Требования',
  profile_federal: 'Общие',
  profile_crimea: 'Экспертиза Крыма',
  filter_all: 'Все',
  filter_errors: 'Ошибки',
  filter_warnings: 'Предупреждения',
  severity_error: 'Ошибка',
  severity_warning: 'Предупреждение',
  package_check_files: 'Файлов',
  package_check_no_findings: 'Замечаний нет.',
  package_check_source: 'Основание',
  package_check_stale: 'Набор файлов изменился — проверьте пакет заново.',
  package_check_rules_version: 'Версия правил', // задача 1.2
  package_check_note:
    'Контрольные суммы сверяются, только если выбран CRC32 и данные УЛ лежат рядом в файле «имя.ИУЛ.json».',
  // Подписи (задача 1.4)
  signatures_title: 'Подписи',
  signatures_note:
    'Предварительная проверка без сети: doc-hash только читает, что записано в файле подписи. Это не проверка квалифицированной электронной подписи: не проверяются математическая верность подписи, то, что подписан именно этот файл, срок действия и отзыв сертификата, полномочия удостоверяющего центра. Юридически значимую проверку делает экспертиза или программа проверки УКЭП.',
  signatures_summary: 'Файлов с подписью',
  signatures_orphans: 'Подписи без файла',
  signatures_column_file: 'Файл',
  signatures_column_signature: 'Файл подписи',
  signatures_column_signers: 'Что записано в подписи',
  signatures_missing: 'нет подписи',
  signatures_count: 'подписантов',
  signature_signer_unknown: 'сертификата подписанта нет в файле',
  signature_signed_at: 'время подписи по данным подписанта',
  signature_certificate_valid: 'сертификат действует',
  signature_no_signers: 'подписантов в файле нет',
  signature_attached: 'подпись присоединённая: подписанный файл внутри',
  signature_not_cms: 'не удалось прочитать: файл не похож на подпись CMS',
  signature_too_large: 'не читали: файл подписи слишком большой',
  signature_not_read: 'содержимое не читали',
  // Текстовый слой PDF (задача 1.3)
  package_check_mark_scanned: 'Это скан с бумажного оригинала',
  package_check_scanned_list: 'Отмечены как сканы с бумажного оригинала, текстовый слой у них не проверяется',
  package_check_unmark_scanned: 'Снять отметку',
  // Перечень для заключения и отчёт о готовности (задача 1.5)
  report_export_title: 'Выгрузка результатов',
  report_export_note:
    'Перечень файлов — колонки раздела 3.1.1 заключения: путь, имя, формат, размер, дата изменения, CRC32 (строчными), файл подписи. Для Excel берите XLSX: открывая CSV, Excel может отбросить ведущие нули CRC32.',
  report_export_csv: 'Перечень, CSV',
  report_export_xlsx: 'Перечень и замечания, XLSX',
  report_export_pdf: 'Отчёт о готовности, PDF',
  report_export_running: 'Готовим файл…',
  report_export_failed: 'Не удалось сформировать файл',
  report_missing_crc32: 'Файлов без CRC32',
  report_missing_crc32_hint:
    'Отметьте алгоритм CRC32 и посчитайте суммы, иначе колонка CRC32 в перечне останется пустой.',
  report_file_register: 'Перечень файлов',
  report_file_report: 'Отчёт о проверке пакета',
  report_sheet_register: 'Перечень файлов',
  report_sheet_findings: 'Замечания',
  report_column_path: 'Относительный путь',
  report_column_name: 'Имя файла',
  report_column_format: 'Формат',
  report_column_size: 'Размер, байт',
  report_column_modified: 'Дата и время изменения',
  report_column_crc32: 'CRC32',
  report_column_signature: 'Файл подписи',
  report_column_severity: 'Уровень',
  report_column_code: 'Код правила',
  report_column_finding: 'Замечание',
  report_column_hint: 'Что сделать',
  report_column_source: 'Основание',
  report_title: 'Отчёт о готовности пакета к экспертизе',
  report_subject: 'Предварительная проверка пакета проектной документации в doc-hash',
  report_checked_at: 'Дата проверки',
  report_summary: 'Сводка',
  report_files: 'Файлов',
  report_errors: 'Ошибок',
  report_warnings: 'Предупреждений',
  report_verdict_errors: 'Есть ошибки: с ними пакет вернут. Исправьте их до подачи.',
  report_verdict_warnings: 'Ошибок нет. Есть предупреждения — проверьте их до подачи.',
  report_verdict_clean: 'Замечаний нет.',
  report_disclaimer:
    'Предварительная проверка без сети по правилам doc-hash (источники — в строке «Основание» у каждого замечания). Не заменяет проверку экспертизы; подписи юридически не проверялись.',
  report_findings_title: 'Замечания по файлам',
  report_page: 'стр.',
  report_page_of: 'из',
};
