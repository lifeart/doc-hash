import { Component } from '@lifeart/gxt';
import { type DocumentField } from '@/utils/constants';
import { Input } from '@/components/Input';
import { Label } from '@/components/Label';
import { t } from '@/utils/t';

export class DocumentForm extends Component<{
  Args: {
    designation: string;
    documentName: string;
    serialNumber: number | string;
    objectName: string;
    lastChangeNumber: number;
    onChange: (field: DocumentField, value: string | number) => void;
  };
}> {
  onChange = (field: DocumentField, e: Event) => {
    const target = e.target as HTMLInputElement;
    if (field === 'serialNumber') {
      const v = target.valueAsNumber;
      if (isNaN(v)) {
        this.args.onChange(field, '');
        return;
      } else {
        this.args.onChange(field, v);
        return;
      }
    } else if (field === 'lastChangeNumber') {
      this.args.onChange(field, target.valueAsNumber);
    } else {
      this.args.onChange(field, target.value);
    }
  };

  <template>
    <div class='grid gap-4 md:grid-cols-2'>
      <div class='md:col-span-2'>
        <Label @for='object-name'>{{t.object_name}}:</Label>
        <Input
          type='text'
          id='object-name'
          @value={{@objectName}}
          {{on 'input' (fn this.onChange 'objectName')}}
        />
      </div>
      <div class='md:col-span-2'>
        <Label @for='designation'>{{t.designation}}:</Label>
        <Input
          type='text'
          id='designation'
          @value={{@designation}}
          {{on 'input' (fn this.onChange 'designation')}}
        />
      </div>
      <div class='md:col-span-2'>
        <Label @for='document-name'>{{t.document_name}}:</Label>
        <textarea
          id='document-name'
          value={{@documentName}}
          class='field'
          rows='2'
          {{on 'input' (fn this.onChange 'documentName')}}
        ></textarea>
      </div>
      <div>
        <Label @for='version'>{{t.serial_number}}:</Label>
        <Input
          type='number'
          min='0'
          max='99999999'
          step='1'
          id='version'
          @value={{@serialNumber}}
          {{on 'input' (fn this.onChange 'serialNumber')}}
        />
      </div>
      <div>
        <Label @for='last-change-number'>{{t.last_change_number}}:</Label>
        <Input
          type='number'
          min='1'
          max='9999'
          step='1'
          id='last-change-number'
          @value={{@lastChangeNumber}}
          {{on 'input' (fn this.onChange 'lastChangeNumber')}}
        />
      </div>
    </div>
  </template>
}
