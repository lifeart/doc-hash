import { Component, tracked } from '@lifeart/gxt';
import { t } from '@/utils/t';
import { PersonEditor } from '@/components/PersonEditor';
import {
  DirectoryError,
  exportDirectory,
  findConflicts,
  mergePeople,
  parseDirectoryBackup,
  removePerson,
  sortPeople,
  upsertPerson,
} from '@/people/directory';
import { facsimileSrc, personDisplayName, todayIso } from '@/people/signers';
import { currentTimeZone } from '@/utils/time-zone';
import type { Person } from '@/people/types';

/** Резервная копия больше этого — точно не наш файл (2000 человек × картинка). */
const BACKUP_MAX_FILE_BYTES = 200 * 1024 * 1024;

// Справочник подписантов: список, карточка, неактивные, резервная копия.
// Хранение — в App (IndexedDB), сюда приходит список и колбэк на изменение.
export class PeopleDirectory extends Component<{
  Args: {
    people: Person[];
    onChange: (people: Person[]) => void;
  };
}> {
  /** id редактируемого человека, 'new' — новая карточка. */
  @tracked editing: string | null = null;
  @tracked message = '';
  @tracked error = '';

  get rows() {
    return sortPeople(this.args.people).map((person) => ({
      person,
      name: personDisplayName(person),
      details: [person.position, person.defaultRole].filter(Boolean).join(' · '),
      src: person.facsimile ? facsimileSrc(person.facsimile) : '',
      toggleLabel: person.inactive ? t.people_mark_active : t.people_mark_inactive,
      isEditing: this.editing === person.id,
    }));
  }
  get isEmpty() {
    return this.args.people.length === 0;
  }
  get isAdding() {
    return this.editing === 'new';
  }
  get isIdle() {
    return this.editing === null;
  }
  add = () => {
    this.editing = 'new';
    this.message = '';
  };
  edit = (person: Person) => {
    this.editing = person.id;
    this.message = '';
  };
  cancel = () => {
    this.editing = null;
  };
  save = (person: Person) => {
    this.args.onChange(upsertPerson(this.args.people, person));
    this.editing = null;
  };
  toggleInactive = (person: Person) => {
    this.args.onChange(upsertPerson(this.args.people, { ...person, inactive: !person.inactive }));
  };
  remove = (person: Person) => {
    if (!window.confirm(`${t.people_delete_confirm} «${personDisplayName(person)}»?`)) return;
    this.args.onChange(removePerson(this.args.people, person.id));
  };
  exportBackup = () => {
    const blob = new Blob([exportDirectory(this.args.people)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${t.people_backup_file}_${todayIso(new Date(), currentTimeZone())}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  importBackup = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.message = '';
    this.error = '';
    try {
      if (file.size > BACKUP_MAX_FILE_BYTES) throw new DirectoryError(t.people_err_too_many);
      const incoming = parseDirectoryBackup(await file.text());
      const conflicts = findConflicts(this.args.people, incoming);
      const onConflict =
        conflicts.length && window.confirm(`${t.people_import_conflict}: ${conflicts.length}. ${t.people_import_conflict_question}`)
          ? 'replace'
          : 'keep';
      const result = mergePeople(this.args.people, incoming, onConflict);
      this.args.onChange(result.people);
      this.message = `${t.people_import_done}: ${t.people_import_added} ${result.added}, ${t.people_import_replaced} ${result.replaced}, ${t.people_import_kept} ${result.kept}.`;
    } catch (err) {
      const detail = err instanceof DirectoryError ? err.message : t.people_err_format;
      if (!(err instanceof DirectoryError)) console.error(err);
      this.error = `${t.people_import_failed}: ${detail}.`;
    }
  };
  <template>
    <div class='pb-2'>
      <p class='mx-4 text-sm text-gray-600'>{{t.people_intro}}</p>
      <p class='mx-4 mt-1 text-sm text-gray-600'>{{t.facsimile_disclaimer}}</p>
      {{#if this.isEmpty}}
        <p class='mx-4 mt-3 text-sm text-gray-500'>{{t.people_empty}}</p>
      {{/if}}
      <ul role='list' class='m-4 divide-y divide-gray-200'>
        {{#each this.rows as |row|}}
          <li class='py-2' data-test-person-row>
            {{#if row.isEditing}}
              <PersonEditor @person={{row.person}} @onSave={{this.save}} @onCancel={{this.cancel}} />
            {{else}}
              <div class='flex flex-wrap items-center gap-3'>
                <div class='min-w-0 flex-auto'>
                  <div class={{if row.person.inactive 'text-gray-400 line-through' 'text-gray-900'}}>{{row.name}}</div>
                  <div class='text-sm text-gray-500'>
                    {{row.details}}
                    {{#if row.person.inactive}}
                      <span class='ml-1 rounded bg-gray-100 px-1 text-gray-600' title={{t.people_inactive_hint}}>{{t.people_inactive}}</span>
                    {{/if}}
                  </div>
                </div>
                {{#if row.src}}
                  <img src={{row.src}} alt={{t.facsimile_alt}} title={{t.people_has_facsimile}} class='h-8 max-w-[8rem] object-contain' />
                {{/if}}
                <div class='flex gap-1 text-sm'>
                  <button type='button' class='rounded px-2 py-1 ring-1 ring-gray-300 hover:bg-gray-50' {{on 'click' (fn this.edit row.person)}}>{{t.people_edit}}</button>
                  <button type='button' class='rounded px-2 py-1 ring-1 ring-gray-300 hover:bg-gray-50' {{on 'click' (fn this.toggleInactive row.person)}}>{{row.toggleLabel}}</button>
                  <button type='button' class='rounded px-2 py-1 text-red-700 ring-1 ring-gray-300 hover:bg-red-50' {{on 'click' (fn this.remove row.person)}}>{{t.people_delete}}</button>
                </div>
              </div>
            {{/if}}
          </li>
        {{/each}}
      </ul>
      {{#if this.isAdding}}
        <PersonEditor @person={{null}} @onSave={{this.save}} @onCancel={{this.cancel}} />
      {{/if}}
      {{#if this.message}}
        <p role='status' class='mx-4 mt-2 rounded bg-green-50 px-3 py-2 text-sm text-green-900'>{{this.message}}</p>
      {{/if}}
      {{#if this.error}}
        <p role='alert' class='mx-4 mt-2 rounded bg-red-50 px-3 py-2 text-sm text-red-800'>{{this.error}}</p>
      {{/if}}
      <div class='mx-4 mt-3 flex flex-wrap gap-2 text-sm'>
        {{#if this.isIdle}}
          <button
            type='button'
            class='rounded bg-slate-950 px-3 py-1 font-semibold text-white hover:bg-slate-700'
            {{on 'click' this.add}}
          >{{t.people_add}}</button>
        {{/if}}
        <button
          type='button'
          class='rounded bg-white px-3 py-1 ring-1 ring-gray-300 hover:bg-gray-50 disabled:opacity-50'
          disabled={{this.isEmpty}}
          {{on 'click' this.exportBackup}}
        >{{t.people_export}}</button>
        <label class='cursor-pointer rounded bg-white px-3 py-1 ring-1 ring-gray-300 hover:bg-gray-50'>
          {{t.people_import}}
          <input type='file' accept='.json,application/json' class='sr-only' {{on 'change' this.importBackup}} />
        </label>
      </div>
    </div>
  </template>
}
