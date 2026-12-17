import { Component, tracked } from '@lifeart/gxt';
import { t } from '@/utils/t';
import { read, write } from '@/utils/persisted';
import { AlgorithmType } from '@/utils/constants';
import type { FileDTO } from '@/utils/file-manager';
import { checkPackage } from '@/rules/engine';
import { RULE_MESSAGES, ruleSourceText } from '@/rules/messages';
import { RULES_VERSION } from '@/rules/config';
import type { Finding, PackageEntry, Profile, Severity } from '@/rules/types';
import { collectEntries, type CheckSource } from '@/scan/check-input';
import { signatureOverview } from '@/rules/signature-pairs';
import { signatureRows, type SignatureRow } from '@/utils/signature-text';
import { inspectPdfFile } from '@/scan/pdf-loader';
import { currentTimeZone } from '@/utils/time-zone';
import type { ExportKind } from '@/report/build';

type Filter = 'all' | Severity;

const PROFILES: { value: Profile; label: string }[] = [
  { value: 'federal', label: t.profile_federal },
  { value: 'crimea', label: t.profile_crimea },
];

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: t.filter_all },
  { value: 'error', label: t.filter_errors },
  { value: 'warning', label: t.filter_warnings },
];

/** «Версия правил: 15.12.2026» из config.ts. */
const RULES_VERSION_LABEL = `${t.package_check_rules_version}: ${RULES_VERSION.split('-').reverse().join('.')}`;

const EXPORTS: { kind: ExportKind; label: string }[] = [
  { kind: 'csv', label: t.report_export_csv },
  { kind: 'xlsx', label: t.report_export_xlsx },
  { kind: 'pdf', label: t.report_export_pdf },
];

const isProfile = (value: string): value is Profile => PROFILES.some((p) => p.value === value);

function toggleClass(active: boolean, index: number, count: number) {
  return [
    active ? 'bg-blue-100' : 'bg-white',
    index === 0 ? 'rounded-l-md' : '-ml-px',
    index === count - 1 ? 'rounded-r-md' : '',
  ].join(' ');
}

function toSources(files: FileDTO[]): CheckSource[] {
  return files.map((model) => ({
    relativePath: model.relativePath,
    size: model.fileSize,
    lastModified: model.lastModified,
    file: model.file,
    crc32: model.hash[AlgorithmType.CRC32],
  }));
}

export class PackageCheck extends Component<{
  Args: { files: FileDTO[] };
}> {
  @tracked profile: Profile = (() => {
    const saved = read('checkProfile', 'federal');
    return isProfile(saved) ? saved : 'federal';
  })();
  @tracked filter: Filter = 'all';
  @tracked findings: Finding[] | null = null;
  @tracked fileCount = 0;
  @tracked isChecking = false;
  @tracked signatureRows: SignatureRow[] = [];
  /** Объекты, а не строки: в продакшен-сборке GXT не перебирает примитивы в #each. */
  @tracked orphanSignatures: { path: string }[] = [];
  @tracked checkError = '';
  /** Пути, отмеченные пользователем как сканы с бумажного оригинала: E03 для них не проверяется. */
  @tracked scanned: string[] = [];
  /** Какой файл выгрузки сейчас готовится. */
  @tracked exporting: ExportKind | null = null;
  @tracked exportError = '';
  checkedFiles: FileDTO[] | null = null;
  entries: PackageEntry[] = [];
  /** Время последней проверки, мс: идёт в отчёт и в имя файла выгрузки. */
  checkedAt = 0;
  run = 0;

  /** Отмеченные сканы среди проверенных файлов. */
  get scannedInCheck() {
    if (!this.isChecked) return [];
    return this.scanned.filter((path) => this.entries.some((e) => e.path === path));
  }
  get hasScanned() {
    return this.scannedInCheck.length > 0;
  }
  get scannedItems() {
    return this.scannedInCheck.map((path) => ({ path }));
  }
  /** Проверенные файлы с отметками «скан с бумажного оригинала». */
  effectiveEntries(): PackageEntry[] {
    const scanned = new Set(this.scanned);
    return this.entries.map((e) => (scanned.has(e.path) ? { ...e, scannedOriginal: true } : e));
  }
  recheck() {
    this.findings = checkPackage(this.effectiveEntries(), { profile: this.profile, timeZone: currentTimeZone() });
  }

  get profiles() {
    return PROFILES.map((p, i) => ({ ...p, class: toggleClass(p.value === this.profile, i, PROFILES.length) }));
  }
  get filters() {
    return FILTERS.map((f, i) => ({ ...f, class: toggleClass(f.value === this.filter, i, FILTERS.length) }));
  }
  get errorCount() {
    return this.findings?.filter((f) => f.severity === 'error').length ?? 0;
  }
  get warningCount() {
    return this.findings?.filter((f) => f.severity === 'warning').length ?? 0;
  }
  get summary() {
    return `${t.package_check_files}: ${this.fileCount}. ${t.filter_errors}: ${this.errorCount}. ${t.filter_warnings}: ${this.warningCount}.`;
  }
  get signatureSummary() {
    const signed = this.signatureRows.filter((row) => !row.missing).length;
    return `${t.signatures_summary}: ${signed} / ${this.signatureRows.length}.`;
  }
  get exports() {
    return EXPORTS.map((e) => ({ ...e, running: this.exporting === e.kind }));
  }
  get isExporting() {
    return this.exporting !== null;
  }
  /** Файлы без CRC32: в перечне колонка у них пустая. Зависит от findings, чтобы пересчитываться после проверки. */
  get missingCrc32() {
    if (!this.findings) return '';
    const count = this.entries.filter((e) => !e.crc32).length;
    return count ? `${t.report_missing_crc32}: ${count}. ${t.report_missing_crc32_hint}` : '';
  }
  get hasOrphanSignatures() {
    return this.orphanSignatures.length > 0;
  }
  get isChecked() {
    return this.findings !== null;
  }
  get hasFindings() {
    return !!this.findings?.length;
  }
  get isStale() {
    return this.isChecked && this.checkedFiles !== this.args.files;
  }
  /** Замечания по файлам, с учётом фильтра. */
  get groups() {
    const byPath = new Map<string, { path: string; items: { key: string; label: string; class: string; title: string; hint: string; source: string; canMarkScanned: boolean }[] }>();
    for (const finding of this.findings ?? []) {
      if (this.filter !== 'all' && finding.severity !== this.filter) continue;
      const message = RULE_MESSAGES[finding.code];
      const group = byPath.get(finding.path) ?? { path: finding.path, items: [] };
      group.items.push({
        key: finding.code,
        label: finding.severity === 'error' ? t.severity_error : t.severity_warning,
        class: finding.severity === 'error' ? 'text-red-700' : 'text-yellow-700',
        title: message.title,
        hint: message.hint,
        source: ruleSourceText(finding.code),
        canMarkScanned: finding.code === 'E03_no_text_layer',
      });
      byPath.set(finding.path, group);
    }
    return [...byPath.values()];
  }

  onCheck = async () => {
    const run = ++this.run;
    const files = this.args.files;
    this.isChecking = true;
    this.checkError = '';
    try {
      const entries = await collectEntries(toSources(files), {
        timeZone: currentTimeZone(),
        inspectPdf: inspectPdfFile,
      });
      if (run !== this.run) return;
      this.entries = entries;
      this.checkedFiles = files;
      this.checkedAt = Date.now();
      this.exportError = '';
      this.fileCount = entries.length;
      this.recheck();
      const overview = signatureOverview(entries);
      this.signatureRows = signatureRows(overview, currentTimeZone());
      this.orphanSignatures = overview.orphans.map((path) => ({ path }));
    } catch (error) {
      console.error(error);
      if (run === this.run) this.checkError = `${t.package_check_failed}: ${error instanceof Error ? error.message : String(error)}`;
    } finally {
      if (run === this.run) this.isChecking = false;
    }
  };
  selectProfile = (profile: Profile) => {
    this.profile = profile;
    write('checkProfile', profile);
    if (this.findings) this.recheck();
  };
  markScanned = (path: string) => {
    if (!this.scanned.includes(path)) this.scanned = [...this.scanned, path];
    this.recheck();
  };
  unmarkScanned = (path: string) => {
    this.scanned = this.scanned.filter((p) => p !== path);
    this.recheck();
  };
  onExport = async (kind: ExportKind) => {
    if (!this.findings || this.exporting) return;
    this.exporting = kind;
    this.exportError = '';
    try {
      // Лениво: fflate, писатель PDF и шрифты грузятся только при первой выгрузке.
      const { buildExport, download } = await import('@/report/export');
      download(
        await buildExport(kind, {
          entries: this.effectiveEntries(),
          findings: this.findings,
          profile: this.profile,
          checkedAt: this.checkedAt,
          timeZone: currentTimeZone(),
        }),
      );
    } catch (error) {
      console.error(error);
      this.exportError = `${t.report_export_failed}: ${error instanceof Error ? error.message : String(error)}`;
    } finally {
      this.exporting = null;
    }
  };
  selectFilter = (filter: Filter) => {
    this.filter = filter;
  };

  <template>
    <div class='p-3'>
      <p class='text-sm text-gray-700' data-test-check-intro>{{t.package_check_intro}}</p>
      <div class='mt-2 rounded bg-yellow-50 px-3 py-2 text-sm text-yellow-900' data-test-check-disclaimer>
        <p>{{t.package_check_disclaimer}}</p>
        <p class='mt-1' data-test-ukep-note>{{t.ukep_note}}</p>
        <p class='mt-1' data-test-mchd-note>{{t.mchd_note}}</p>
      </div>
      <details class='mt-2 text-sm text-gray-700' data-test-check-help>
        <summary class='cursor-pointer font-semibold'>{{t.help_title}}</summary>
        <p class='mt-1'>{{t.help_terms}}</p>
        <p class='mt-1'>{{t.help_severity}}</p>
        <p class='mt-1'>{{t.help_checked}}</p>
        <p class='mt-1'>{{t.help_not_checked}}</p>
      </details>
      <div class='mt-3 flex flex-wrap items-center gap-2'>
        <span class='text-gray-700'>{{t.package_check_profile}}:</span>
        <div class='isolate flex rounded-md shadow-sm'>
          {{#each this.profiles as |p|}}
            <button
              type='button'
              data-test-profile={{p.value}}
              class='relative inline-flex items-center px-3 py-1 text-sm font-semibold text-gray-900 ring-1 ring-inset ring-gray-300 hover:bg-blue-200 focus:z-10'
              class={{p.class}}
              {{on 'click' (fn this.selectProfile p.value)}}
            >{{p.label}}</button>
          {{/each}}
        </div>
      </div>
      <p class='mt-2 text-sm text-gray-500'>{{t.package_check_note}}</p>
      <p class='mt-1 text-xs text-gray-500' data-test-rules-version>{{RULES_VERSION_LABEL}}</p>
      <button
        type='button'
        data-test-check-package
        class='mt-3 rounded w-full bg-slate-950 px-2 py-2 font-semibold text-white shadow hover:bg-slate-700 disabled:opacity-50'
        disabled={{this.isChecking}}
        {{on 'click' this.onCheck}}
      >{{if this.isChecking t.package_check_running t.package_check_run}}</button>

      {{#if this.checkError}}
        <p role='alert' class='mt-2 text-sm text-red-700' data-test-check-error>{{this.checkError}}</p>
      {{/if}}

      {{#if this.isStale}}
        <p class='mt-2 text-sm text-yellow-800'>{{t.package_check_stale}}</p>
      {{/if}}

      {{#if this.isChecked}}
        <p class='mt-3 font-semibold' data-test-check-summary>{{this.summary}}</p>
        {{#if this.hasFindings}}
          <div class='mt-2 isolate flex rounded-md shadow-sm'>
            {{#each this.filters as |f|}}
              <button
                type='button'
                data-test-filter={{f.value}}
                class='relative inline-flex justify-center items-center flex-grow px-3 py-1 text-sm font-semibold text-gray-900 ring-1 ring-inset ring-gray-300 hover:bg-blue-200 focus:z-10'
                class={{f.class}}
                {{on 'click' (fn this.selectFilter f.value)}}
              >{{f.label}}</button>
            {{/each}}
          </div>
          <ul class='mt-3 space-y-3'>
            {{#each this.groups key='path' as |group|}}
              <li data-test-check-file>
                <div class='font-semibold break-all'>{{group.path}}</div>
                <ul class='mt-1 ml-4 space-y-1'>
                  {{#each group.items key='key' as |item|}}
                    <li class='text-sm' data-test-finding={{item.key}}>
                      <span class={{item.class}}>{{item.label}}:</span>
                      {{item.title}}.
                      <span class='text-gray-700'>{{item.hint}}</span>
                      <span class='block text-xs text-gray-500'>{{item.source}}</span>
                      {{#if item.canMarkScanned}}
                        <button
                          type='button'
                          data-test-mark-scanned
                          class='mt-1 rounded px-2 py-0.5 text-xs ring-1 ring-inset ring-gray-300 hover:bg-blue-200'
                          {{on 'click' (fn this.markScanned group.path)}}
                        >{{t.package_check_mark_scanned}}</button>
                      {{/if}}
                    </li>
                  {{/each}}
                </ul>
              </li>
            {{/each}}
          </ul>
        {{else}}
          <p class='mt-2 text-green-700'>{{t.package_check_no_findings}}</p>
        {{/if}}
        {{#if this.hasScanned}}
          <div class='mt-3 text-sm' data-test-scanned-list>
            <p class='text-gray-700'>{{t.package_check_scanned_list}}:</p>
            <ul class='mt-1 ml-4 space-y-1'>
              {{#each this.scannedItems key='path' as |item|}}
                <li class='break-all' data-test-scanned={{item.path}}>
                  {{item.path}}
                  <button
                    type='button'
                    data-test-unmark-scanned
                    class='ml-2 rounded px-2 py-0.5 text-xs ring-1 ring-inset ring-gray-300 hover:bg-blue-200'
                    {{on 'click' (fn this.unmarkScanned item.path)}}
                  >{{t.package_check_unmark_scanned}}</button>
                </li>
              {{/each}}
            </ul>
          </div>
        {{/if}}

        <section class='mt-6' data-test-export>
          <h3 class='font-semibold'>{{t.report_export_title}}</h3>
          <p class='mt-1 text-sm text-gray-500'>{{t.report_export_note}}</p>
          {{#if this.missingCrc32}}
            <p class='mt-1 text-sm text-yellow-800' data-test-export-missing-crc>{{this.missingCrc32}}</p>
          {{/if}}
          <div class='mt-2 flex flex-wrap gap-2'>
            {{#each this.exports as |e|}}
              <button
                type='button'
                data-test-export-button={{e.kind}}
                class='rounded px-3 py-1 text-sm font-semibold text-gray-900 ring-1 ring-inset ring-gray-300 hover:bg-blue-200 disabled:opacity-50'
                disabled={{this.isExporting}}
                {{on 'click' (fn this.onExport e.kind)}}
              >{{if e.running t.report_export_running e.label}}</button>
            {{/each}}
          </div>
          {{#if this.exportError}}
            <p class='mt-2 text-sm text-red-700' data-test-export-error>{{this.exportError}}</p>
          {{/if}}
        </section>

        <section class='mt-6' data-test-signatures>
          <h3 class='font-semibold'>{{t.signatures_title}}</h3>
          <p class='mt-1 text-sm text-gray-500' data-test-signatures-note>{{t.signatures_note}}</p>
          <p class='mt-2 text-sm' data-test-signatures-summary>{{this.signatureSummary}}</p>
          <table class='mt-2 w-full text-sm border-collapse'>
            <thead>
              <tr class='text-left text-gray-700'>
                <th class='border-b py-1 pr-2'>{{t.signatures_column_file}}</th>
                <th class='border-b py-1 pr-2'>{{t.signatures_column_signature}}</th>
                <th class='border-b py-1'>{{t.signatures_column_signers}}</th>
              </tr>
            </thead>
            <tbody>
              {{#each this.signatureRows key='path' as |row|}}
                <tr class='align-top' data-test-signature-row>
                  <td class='border-b py-1 pr-2 break-all'>{{row.path}}</td>
                  {{#if row.missing}}
                    <td class='border-b py-1 pr-2 text-red-700' colspan='2'>{{t.signatures_missing}}</td>
                  {{else}}
                    <td class='border-b py-1 pr-2 break-all'>
                      {{#each row.signatures key='name' as |sig|}}
                        <div>{{sig.name}}</div>
                      {{/each}}
                      {{#if row.count}}<div class='text-xs text-gray-500'>{{row.count}}</div>{{/if}}
                    </td>
                    <td class='border-b py-1'>
                      {{#each row.signatures key='name' as |sig|}}
                        <div class='whitespace-pre-line'>{{sig.text}}</div>
                      {{/each}}
                    </td>
                  {{/if}}
                </tr>
              {{/each}}
            </tbody>
          </table>
          {{#if this.hasOrphanSignatures}}
            <p class='mt-3 font-semibold text-red-700'>{{t.signatures_orphans}}:</p>
            <ul class='ml-4 text-sm'>
              {{#each this.orphanSignatures key='path' as |item|}}
                <li class='break-all' data-test-orphan-signature>{{item.path}}</li>
              {{/each}}
            </ul>
          {{/if}}
        </section>
      {{/if}}
    </div>
  </template>
}
