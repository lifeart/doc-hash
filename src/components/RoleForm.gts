import { Component, tracked } from '@lifeart/gxt';
import { roles, type User } from '@/utils/constants';
import { RoleList } from '@/components/RoleList';
import { Input } from '@/components/Input';
import { t } from '@/utils/t';
import type { Person } from '@/people/types';
import { personDisplayName, userFromPerson } from '@/people/signers';
import { sortPeople } from '@/people/directory';

export class RoleForm extends Component<{
  Args: {
    users: Array<User>;
    people?: Person[];
    onRemove: (user: User) => void;
    onAdd: (user: User) => void;
    onUpdate?: (user: User, patch: Partial<User>) => void;
    onSaveToDirectory?: (user: User) => void;
  };
}> {
  @tracked personId = '';
  @tracked personRole = '';
  get people() {
    return this.args.people ?? [];
  }
  /** Неактивных подписантом не добавить: за уволенных не подписывают. */
  get activePeople() {
    return sortPeople(this.people.filter((p) => !p.inactive)).map((p) => ({
      id: p.id,
      label: [personDisplayName(p), p.position].filter(Boolean).join(', '),
      selected: p.id === this.personId,
    }));
  }
  get hasPeople() {
    return this.activePeople.length > 0;
  }
  get isPersonFormInvalid() {
    return !this.personId;
  }
  setPerson = (event: Event) => {
    this.personId = (event.target as HTMLSelectElement).value;
    const person = this.people.find((p) => p.id === this.personId);
    this.personRole = person?.defaultRole ?? '';
  };
  setPersonRole = (event: Event) => {
    this.personRole = (event.target as HTMLInputElement).value;
  };
  onAddPerson = (e: Event) => {
    e.preventDefault();
    const person = this.people.find((p) => p.id === this.personId && !p.inactive);
    if (!person) return;
    this.args.onAdd(userFromPerson(person, this.personRole));
    this.personId = '';
    this.personRole = '';
  };
  @tracked role = '';
  @tracked lastName = '';
  onAdd = (e: Event) => {
    e.preventDefault();
    this.args.onAdd({ role: this.role, lastName: this.lastName });
    this.role = '';
    this.lastName = '';
    requestAnimationFrame(() => {
      document.getElementById('roles-list')?.focus();
    });
  };
  setRole = (event: Event) => {
    this.role = (event.target as HTMLInputElement).value;
  };
  setLastName = (event: Event) => {
    this.lastName = (event.target as HTMLInputElement).value;
  };
  get isFormInvalid() {
    return !this.role.length || !this.lastName.length;
  }
  <template>
    <div>
      {{#if (not @users.length)}}
        <div
          class='mt-4 ml-4 text-orange-500'
        >{{t.specify_role_and_surname}}</div>
      {{/if}}
      <ul role='list' class='divide-y divide-gray-200 m-4'>
        {{#each @users as |user|}}
          <RoleList
            @user={{user}}
            @people={{this.people}}
            @onRemove={{@onRemove}}
            @onUpdate={{@onUpdate}}
            @onSaveToDirectory={{@onSaveToDirectory}}
          />
        {{/each}}
      </ul>

      {{#if this.hasPeople}}
        <form class='flex flex-wrap justify-between py-2' data-test-signer-from-directory {{on 'submit' this.onAddPerson}}>
          <div class='w-full md:w-2/5 px-4 mb-4 md:mb-0'>
            <select
              class='bg-white border-2 border-gray-200 text-black w-full p-2 rounded-md'
              aria-label={{t.signers_from_directory}}
              data-test-signer-person
              {{on 'change' this.setPerson}}
            >
              <option value='' selected={{this.isPersonFormInvalid}}>{{t.signers_choose_person}}</option>
              {{#each this.activePeople as |person|}}
                <option value={{person.id}} selected={{person.selected}}>{{person.label}}</option>
              {{/each}}
            </select>
          </div>
          <div class='w-full md:w-2/5 px-4 mb-4 md:mb-0'>
            <Input
              type='text'
              placeholder={{t.role}}
              class='border-gray-200'
              list='roles_list'
              @value={{this.personRole}}
              {{on 'input' this.setPersonRole}}
            />
          </div>
          <div class='w-full md:w-1/5 px-4'>
            <button
              class='rounded bg-white p-3 text-sm font-semibold text-gray-900 shadow-sm ring-1 ring-inset ring-gray-300 hover:bg-gray-50 w-full disabled:opacity-50'
              type='submit'
              disabled={{this.isPersonFormInvalid}}
            >{{t.add}}</button>
          </div>
        </form>
        <div class='px-4 text-sm text-gray-500'>{{t.signers_quick}}</div>
      {{/if}}

      {{! ROLE LIST }}
      <div class='py-2'>
        <form class='flex flex-wrap justify-between' {{on 'submit' this.onAdd}}>
          <div class='w-full md:w-2/5 px-4 mb-4 md:mb-0'>
            <Input
              type='text'
              placeholder={{t.role}}
              class={{if
                (not this.role.length)
                'border-orange-200'
                'border-blue-400'
              }}
              list='roles_list'
              id='roles-list'
              @value={{this.role}}
              required={{true}}
              {{on 'input' this.setRole}}
            />
            <datalist id='roles_list'>
              {{#each roles as |role|}}
                <option value={{role.value}}>{{role.label}}</option>
              {{/each}}
            </datalist>
          </div>
          <div class='w-full md:w-2/5 px-4 mb-4 md:mb-0'>
            <Input
              type='text'
              placeholder={{t.surname}}
              class={{if
                (not this.lastName.length)
                'border-orange-200'
                'border-blue-400'
              }}
              @value={{this.lastName}}
              required={{true}}
              {{on 'input' this.setLastName}}
            />
          </div>
          <div class='w-full md:w-1/5 px-4'>
            <div class='d-grid'>
              <button
                class='rounded bg-white p-3 text-sm font-semibold text-gray-900 shadow-sm ring-1 ring-inset ring-gray-300 hover:bg-gray-50 w-full'
                class={{if this.isFormInvalid 'btn-secondary' 'btn-primary'}}
                type='submit'
              >{{t.add}}</button>
            </div>
          </div>
        </form>
      </div>

    </div>
  </template>
}
