import { Component, tracked } from '@lifeart/gxt';
import { t } from '@/utils/t';
import { roles } from '@/utils/constants';
import { Input } from '@/components/Input';
import { SignaturePad } from '@/components/SignaturePad';
import { createPerson } from '@/people/directory';
import { decodeImageFile, FacsimileError } from '@/people/decode';
import { processFacsimile, toFacsimile, type RgbaImage } from '@/people/image';
import { facsimileSrc } from '@/people/signers';
import { fitSignature, pxToMm, clampScale, SCALE_DEFAULT } from '@/people/fit';
import { signatureBoxPx } from '@/people/iul-geometry';
import type { Facsimile, Person } from '@/people/types';

const mm = (px: number) => `${pxToMm(px).toFixed(2)}mm`;

// Карточка человека: ФИО, должность, роль по умолчанию, факсимиле и его размер в ИУЛ.
export class PersonEditor extends Component<{
  Args: {
    person: Person | null;
    onSave: (person: Person) => void;
    onCancel: () => void;
  };
}> {
  @tracked lastName = this.args.person?.lastName ?? '';
  @tracked initials = this.args.person?.initials ?? '';
  @tracked position = this.args.person?.position ?? '';
  @tracked defaultRole = this.args.person?.defaultRole ?? '';
  @tracked scale = this.args.person?.signatureScale ?? SCALE_DEFAULT;
  @tracked facsimile: Facsimile | null = this.args.person?.facsimile ?? null;
  /** Раскодированный исходник: нужен, чтобы переключать «убрать фон» без повторной загрузки. */
  @tracked source: RgbaImage | null = null;
  @tracked removeBackground = true;
  @tracked drawing = false;
  @tracked busy = false;
  @tracked error = '';
  @tracked showRequired = false;

  get isNew() {
    return this.args.person === null;
  }
  get hasFacsimile() {
    return this.facsimile !== null;
  }
  get facsimileUrl() {
    return this.facsimile ? facsimileSrc(this.facsimile) : '';
  }
  get box() {
    return signatureBoxPx();
  }
  get boxWidth() {
    return mm(this.box.width);
  }
  get boxHeight() {
    return mm(this.box.height);
  }
  get fit() {
    return this.facsimile ? fitSignature(this.facsimile, this.box, { scale: this.scale }) : { width: 0, height: 0 };
  }
  get fitWidth() {
    return mm(this.fit.width);
  }
  get fitHeight() {
    return mm(this.fit.height);
  }
  get scaleLabel() {
    return `${this.scale} %`;
  }
  get lastNameMissing() {
    return this.showRequired && !this.lastName.trim();
  }

  reprocess() {
    if (!this.source) return;
    const result = processFacsimile(this.source, { removeBackground: this.removeBackground });
    if (result.ok) {
      this.facsimile = toFacsimile(result.image);
      this.error = '';
    } else {
      this.error = t.facsimile_empty;
    }
  }
  onFile = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.busy = true;
    this.error = '';
    try {
      this.source = await decodeImageFile(file);
      this.reprocess();
    } catch (err) {
      this.error = err instanceof FacsimileError ? err.message : t.facsimile_unreadable;
      if (!(err instanceof FacsimileError)) console.error(err);
    } finally {
      this.busy = false;
    }
  };
  onDrawn = (image: RgbaImage) => {
    this.drawing = false;
    this.source = image;
    this.reprocess();
  };
  startDrawing = () => {
    this.drawing = true;
  };
  stopDrawing = () => {
    this.drawing = false;
  };
  toggleBackground = (e: Event) => {
    this.removeBackground = (e.target as HTMLInputElement).checked;
    this.reprocess();
  };
  clearFacsimile = () => {
    this.facsimile = null;
    this.source = null;
    this.error = '';
  };
  setScale = (e: Event) => {
    this.scale = clampScale((e.target as HTMLInputElement).value);
  };
  setField = (field: 'lastName' | 'initials' | 'position' | 'defaultRole', e: Event) => {
    this[field] = (e.target as HTMLInputElement).value;
  };
  save = (e: Event) => {
    e.preventDefault();
    if (!this.lastName.trim()) {
      this.showRequired = true;
      return;
    }
    const previous = this.args.person;
    this.args.onSave(
      createPerson({
        id: previous?.id,
        inactive: previous?.inactive ?? false,
        lastName: this.lastName,
        initials: this.initials,
        position: this.position,
        defaultRole: this.defaultRole,
        facsimile: this.facsimile,
        signatureScale: this.scale,
      }),
    );
  };
  <template>
    <form class='m-4 rounded border border-gray-200 p-3' {{on 'submit' this.save}}>
      <div class='grid gap-2 md:grid-cols-2'>
        <label class='text-sm text-gray-700'>{{t.people_last_name}} *
          <Input
            @value={{this.lastName}}
            class={{if this.lastNameMissing 'border-red-400' 'border-gray-200'}}
            {{on 'input' (fn this.setField 'lastName')}}
          />
        </label>
        <label class='text-sm text-gray-700'>{{t.people_initials}}
          <Input @value={{this.initials}} class='border-gray-200' {{on 'input' (fn this.setField 'initials')}} />
        </label>
        <label class='text-sm text-gray-700'>{{t.people_position}}
          <Input @value={{this.position}} class='border-gray-200' {{on 'input' (fn this.setField 'position')}} />
        </label>
        <label class='text-sm text-gray-700'>{{t.people_default_role}}
          <Input
            @value={{this.defaultRole}}
            class='border-gray-200'
            list='people_roles_list'
            {{on 'input' (fn this.setField 'defaultRole')}}
          />
          <datalist id='people_roles_list'>
            {{#each roles as |role|}}
              <option value={{role.value}}>{{role.label}}</option>
            {{/each}}
          </datalist>
        </label>
      </div>
      {{#if this.lastNameMissing}}
        <p role='alert' class='mt-1 text-sm text-red-700'>{{t.people_last_name_required}}</p>
      {{/if}}

      <fieldset class='mt-3'>
        <legend class='text-sm font-semibold text-gray-900'>{{t.facsimile_title}}</legend>
        <p class='mt-1 rounded bg-yellow-50 px-3 py-2 text-sm text-yellow-900'>{{t.facsimile_disclaimer}}</p>
        <div class='mt-2 flex flex-wrap items-center gap-2'>
          <label class='cursor-pointer rounded bg-white px-3 py-1 text-sm ring-1 ring-gray-300 hover:bg-gray-50'>
            {{t.facsimile_upload}}
            <input type='file' accept='image/png,image/jpeg' class='sr-only' {{on 'change' this.onFile}} />
          </label>
          <button
            type='button'
            class='rounded bg-white px-3 py-1 text-sm ring-1 ring-gray-300 hover:bg-gray-50'
            {{on 'click' this.startDrawing}}
          >{{t.facsimile_draw}}</button>
          {{#if this.hasFacsimile}}
            <button
              type='button'
              class='rounded bg-white px-3 py-1 text-sm text-red-700 ring-1 ring-gray-300 hover:bg-red-50'
              {{on 'click' this.clearFacsimile}}
            >{{t.facsimile_remove}}</button>
          {{/if}}
        </div>
        <label class='mt-2 inline-flex items-center gap-2 text-sm text-gray-700'>
          <input
            type='checkbox'
            class='h-4 w-4'
            checked={{this.removeBackground}}
            {{on 'change' this.toggleBackground}}
          />
          {{t.facsimile_remove_background}}
        </label>
        {{#if this.drawing}}
          <SignaturePad @onDone={{this.onDrawn}} @onCancel={{this.stopDrawing}} />
        {{/if}}
        {{#if this.error}}
          <p role='alert' class='mt-2 rounded bg-red-50 px-3 py-2 text-sm text-red-800'>{{this.error}}</p>
        {{/if}}
        {{#if this.hasFacsimile}}
          <div class='mt-3'>
            <label class='text-sm text-gray-700'>{{t.facsimile_scale}}: {{this.scaleLabel}}
              <input
                type='range'
                class='block w-64'
                {{! пределы — SCALE_MIN и SCALE_MAX в people/fit.ts }}
                min='50'
                max='150'
                step='5'
                value={{this.scale}}
                {{on 'input' this.setScale}}
              />
            </label>
            <p class='mt-2 text-sm text-gray-600'>{{t.facsimile_preview}}</p>
            <div
              class='mt-1 flex items-center justify-center border border-black bg-white'
              style.width={{this.boxWidth}}
              style.height={{this.boxHeight}}
            >
              <img
                src={{this.facsimileUrl}}
                alt={{t.facsimile_alt}}
                style.width={{this.fitWidth}}
                style.height={{this.fitHeight}}
              />
            </div>
          </div>
        {{/if}}
      </fieldset>

      <div class='mt-3 flex gap-2'>
        <button
          type='submit'
          class='rounded bg-slate-950 px-3 py-1 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50'
          disabled={{this.busy}}
        >{{t.people_save}}</button>
        <button
          type='button'
          class='rounded bg-white px-3 py-1 text-sm ring-1 ring-gray-300'
          {{on 'click' @onCancel}}
        >{{t.people_cancel}}</button>
      </div>
    </form>
  </template>
}
