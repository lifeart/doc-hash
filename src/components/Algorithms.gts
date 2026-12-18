import { Component } from '@lifeart/gxt';
import { AlgorithmType, algos } from '@/utils/constants';
import type { HexCase } from '@/utils/checksum';
import { t } from '@/utils/t';

function includes(items: string[], item: string) {
  return items.includes(item);
}

// Последнюю галочку снять нельзя: без алгоритма ИУЛ не собрать.
function isLastSelected(items: string[], item: string) {
  return items.length === 1 && items[0] === item;
}

export class Algorithms extends Component<{
  Args: {
    selected: AlgorithmType[];
    onToggle: (alg: AlgorithmType) => void;
    crc32Case: HexCase;
    onCrc32CaseChange: (value: HexCase) => void;
  };
  Element: HTMLDivElement;
}> {
  get items() {
    return algos.map((alg) => ({ ...alg, id: `algo-${alg.value}` }));
  }
  get showCrc32Case() {
    return this.args.selected.includes(AlgorithmType.CRC32);
  }
  get isCrc32Lower() {
    return this.args.crc32Case === 'lower';
  }
  onCrc32CaseChange = (e: Event) => {
    const checked = (e.target as HTMLInputElement).checked;
    this.args.onCrc32CaseChange(checked ? 'lower' : 'upper');
  };
  <template>
    <div class='w-full' ...attributes>
      <div class='flex flex-wrap gap-x-6 gap-y-2'>
        {{#each this.items as |alg|}}
          <label
            for={{alg.id}}
            class='inline-flex cursor-pointer select-none items-center gap-2 text-sm font-medium text-slate-800'
          >
            <input
              type='checkbox'
              id={{alg.id}}
              class='checkbox'
              checked={{includes @selected alg.value}}
              disabled={{isLastSelected @selected alg.value}}
              {{on 'change' (fn @onToggle alg.value)}}
            />
            {{alg.label}}
          </label>
        {{/each}}
      </div>
      {{#if this.showCrc32Case}}
        <label
          for='crc32-lower'
          class='mt-2 inline-flex cursor-pointer select-none items-center gap-2 text-sm text-slate-700'
        >
          <input
            type='checkbox'
            id='crc32-lower'
            class='checkbox'
            checked={{this.isCrc32Lower}}
            {{on 'change' this.onCrc32CaseChange}}
          />
          {{t.crc32_lower_case}}
        </label>
      {{/if}}
    </div>
  </template>
}
