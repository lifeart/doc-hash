import { Component } from '@lifeart/gxt';
import type { User } from '@/utils/constants';
import type { Person, SigningDateMode } from '@/people/types';
import { findPerson, personDisplayName } from '@/people/signers';
import { t } from '@/utils/t';

const DATE_MODES: { value: SigningDateMode; label: string }[] = [
  { value: 'empty', label: t.signers_date_empty },
  { value: 'today', label: t.signers_date_today },
  { value: 'manual', label: t.signers_date_manual },
];

export class RoleList extends Component<{
  Args: {
    user: User;
    people: Person[];
    onRemove: (user: User) => void;
    onUpdate?: (user: User, patch: Partial<User>) => void;
    onSaveToDirectory?: (user: User) => void;
  };
}> {
  get person() {
    return findPerson(this.args.people, this.args.user.personId);
  }
  get name() {
    return this.person ? personDisplayName(this.person) : this.args.user.lastName;
  }
  get dateMode(): SigningDateMode {
    return this.args.user.dateMode ?? 'empty';
  }
  get dateModes() {
    return DATE_MODES.map((m) => ({ ...m, selected: m.value === this.dateMode }));
  }
  get isManualDate() {
    return this.dateMode === 'manual';
  }
  get manualDate() {
    return this.args.user.date ?? '';
  }
  get hasFacsimile() {
    return !!this.person?.facsimile;
  }
  get facsimileChecked() {
    return this.args.user.facsimile !== false;
  }
  get isInactive() {
    return !!this.person?.inactive;
  }
  get isMissing() {
    return !!this.args.user.personId && !this.person;
  }
  get canSaveToDirectory() {
    return !this.args.user.personId && typeof this.args.onSaveToDirectory === 'function';
  }
  get canEdit() {
    return typeof this.args.onUpdate === 'function';
  }
  update(patch: Partial<User>) {
    this.args.onUpdate?.(this.args.user, patch);
  }
  setDateMode = (e: Event) => {
    const dateMode = (e.target as HTMLSelectElement).value as SigningDateMode;
    this.update({ dateMode });
  };
  setDate = (e: Event) => {
    this.update({ date: (e.target as HTMLInputElement).value });
  };
  setFacsimile = (e: Event) => {
    this.update({ facsimile: (e.target as HTMLInputElement).checked });
  };
  saveToDirectory = () => {
    this.args.onSaveToDirectory?.(this.args.user);
  };
  <template>
    <li class='py-2' data-test-signer-row>
      <div class='flex justify-between'>
        <div class='flex-auto pr-4 w-2/5 text-sm text-slate-600'>{{@user.role}}</div>
        <div class='flex-auto pr-4 w-2/5 text-sm font-medium'>
          {{this.name}}
          {{#if this.isInactive}}
            <span class='ml-1 rounded bg-amber-100 px-1 text-xs text-amber-900'>{{t.signers_inactive_warning}}</span>
          {{/if}}
          {{#if this.isMissing}}
            <span class='ml-1 rounded bg-slate-100 px-1 text-xs text-slate-600'>{{t.signers_person_missing}}</span>
          {{/if}}
        </div>
        <div class='flex-none'>
          <button
            type='button'
            title={{t.signers_remove}}
            class='rounded px-2 text-lg leading-none text-slate-500 hover:bg-red-50 hover:text-red-700'
            {{on 'click' (fn @onRemove @user)}}
          >×</button>
        </div>
      </div>
      {{#if this.canEdit}}
        <div class='mt-1 flex flex-wrap items-center gap-3 text-sm text-slate-700'>
          <label class='inline-flex items-center gap-1'>
            {{t.signers_date}}:
            <select class='field-sm' {{on 'change' this.setDateMode}}>
              {{#each this.dateModes as |mode|}}
                <option value={{mode.value}} selected={{mode.selected}}>{{mode.label}}</option>
              {{/each}}
            </select>
          </label>
          {{#if this.isManualDate}}
            <input
              type='date'
              class='field-sm'
              aria-label={{t.signers_date}}
              value={{this.manualDate}}
              {{on 'change' this.setDate}}
            />
          {{/if}}
          {{#if this.hasFacsimile}}
            <label class='inline-flex items-center gap-1'>
              <input type='checkbox' class='checkbox' data-test-signer-facsimile checked={{this.facsimileChecked}} {{on 'change' this.setFacsimile}} />
              {{t.signers_insert_facsimile}}
            </label>
          {{/if}}
          {{#if this.canSaveToDirectory}}
            <button
              type='button'
              title={{t.signers_save_to_directory_title}}
              class='btn btn-secondary px-2 py-0.5 text-xs'
              {{on 'click' this.saveToDirectory}}
            >{{t.signers_save_to_directory}}</button>
          {{/if}}
        </div>
      {{/if}}
    </li>
  </template>
}
