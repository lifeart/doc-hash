import { type User, AlgorithmType, algos, formatHash } from './constants';
import type { HexCase } from './checksum';
import { type DocumentDTO, type FileDTO } from './file-manager';
import { t } from './t';
import type { Person } from '@/people/types';
import { resolveSigners, type ResolvedSigner } from '@/people/signers';
import {
  IUL_COLUMN_WIDTHS,
  IUL_TABLE_WIDTH,
  SIGNATURE_CELL_MARGIN_TWIPS,
  SIGNATURE_ROW_HEIGHT_TWIPS,
  signatureSizeInSheet,
} from '@/people/iul-geometry';

export type AssuranceSheetData = {
  hashFunction: AlgorithmType[];
  /** Регистр CRC32: в ИУЛ — заглавные (по умолчанию), в заключении — строчные. */
  crc32Case?: HexCase;
  users: User[];
  /** Справочник подписантов: имена и факсимиле для `users` с `personId`. */
  people?: Person[];
  /** Сегодняшняя дата «ДД.ММ.ГГГГ» для подписантов с датой «сегодня». */
  today?: string;
  doc: DocumentDTO;
  files: FileDTO[];
};

export async function createAssuranceSheet(
  data: AssuranceSheetData,
): Promise<Blob> {
  const {
    Document,
    Paragraph,
    Table,
    TableCell,
    TableRow,
    Packer,
    WidthType,
    BorderStyle,
    AlignmentType,
    HeadingLevel,
    TextRun,
    VerticalAlign,
    ImageRun,
    HeightRule,
  } = await import('docx');

  const document = new Document({
    styles: {
      default: {
        document: {
          run: {
            font: 'Times New Roman',
            size: '12pt',
          },
        },
      },
    },
    sections: [
      {
        children: [
          new Paragraph({
            heading: HeadingLevel.TITLE,
            alignment: AlignmentType.CENTER,
            spacing: {
              after: 100,
            },
            children: [new TextRun({
              text: t.assurance_sheet,
              bold: true,
              size: 24,
            })],
          }),
          createAssuranceTable(data),
        ],
      },
    ],
  });

  function createAssuranceTable(data: AssuranceSheetData) {
    const isSingleHashFunction = data.hashFunction.length === 1;
    const firstHashName = data.hashFunction[0];
    const isSingleFileMode = data.files.length === 1;
    const hashOf = (model: FileDTO, algo: AlgorithmType) =>
      formatHash(algo, model.hash[algo], data.crc32Case);
    const rows: any[] = [
      createRow([
        { label: t.serial_number, size: 10, colSpan: 1 },
        { label: t.document_designation, size: 20, colSpan: 2 },
        { label: t.product_name, size: 50, colSpan: 5 },
        { label: t.last_change_number, size: 20, colSpan: 2 },
      ]),
      createRow([
        { label: String(data.doc.serialNumber), size: 10, colSpan: 1 },
        { label: data.doc.designation, size: 20, colSpan: 2 },
        { label: data.doc.documentName, size: 50, colSpan: 5 },
        { label: String(data.doc.lastChangeNumber), size: 20, colSpan: 2 },
      ]),
      isSingleHashFunction ? createRow([
        {
          label: algos.find((a) => a.value === firstHashName)?.label ?? '',
          size: 30,
          colSpan: 3,
        },
        {
          label: data.files.length === 1 ? hashOf(data.files[0], firstHashName) : '',
          size: 70,
          colSpan: 7,
        },
      ]) : null,
    ].filter((el) => el !== null);
    if (isSingleFileMode && !isSingleHashFunction) {
      data.hashFunction.forEach((hash) => {
        rows.push(createRow([
          {
            label: algos.find((a) => a.value === hash)?.label ?? '',
            size: 30,
            colSpan: 3,
          },
          {
            label: data.files.length === 1 ? hashOf(data.files[0], hash) : '',
            size: 70,
            colSpan: 7,
          },
        ]))
      });
    }
    const fileHeadingRow = [
      {
        label: t.file_name,
        size: 30,
        colSpan: 3,
      },
      {
        label: t.last_modified,
        size: 30,
        colSpan: 3,
      },
      {
        label: t.file_size,
        size: 40,
        colSpan: 4,
      },
    ];
    if (data.files.length > 1) {
      fileHeadingRow.push({
        label: t.checksum_value,
        size: 30,
        colSpan: 3,
      });
      fileHeadingRow[1].size = 20;
      fileHeadingRow[1].colSpan = 2;
      fileHeadingRow[2].size = 20;
      fileHeadingRow[2].colSpan = 2;
    }

    rows.push(createRow(fileHeadingRow));

    data.files.forEach((model: FileDTO) => {
      const rowContent = [
        {
          label: model.fileName,
          size: 30,
          colSpan: 3,
        },
        {
          label: model.fileLastModified,
          size: 30,
          colSpan: 3,
        },
        {
          label: model.formattedSize,
          size: 40,
          colSpan: 4,
        },
      ];
      if (data.files.length > 1) {
        const hashLabel: string[] = [];
        data.hashFunction.forEach((hash) => {
          const hashName = algos.find((a) => a.value === hash)?.label ?? '';
          if (isSingleHashFunction) {
            hashLabel.push(hashOf(model, hash));
          } else {
            hashLabel.push(`${hashName}: ${hashOf(model, hash)}`);
          }
        });
        rowContent.push({
          label: hashLabel.join('\n').trim(),
          colSpan: 3,
          size: 30,
        });
        rowContent[1].size = 20;
        rowContent[1].colSpan = 2;
        rowContent[2].size = 20;
        rowContent[2].colSpan = 2;
      }
      const fileRows = [createRow(rowContent)];
      fileRows.forEach((row) => {
        rows.push(row);
      });
    });
    const signers = resolveSigners(data.users, data.people ?? [], data.today ?? '');
    const hasFacsimile = signers.some((signer) => signer.facsimile !== null);
    const signatureCell = (signer: ResolvedSigner): CellSpec => {
      const cell: CellSpec = { label: '', size: 20, colSpan: 2 };
      if (!hasFacsimile) return cell;
      cell.margins = {
        left: SIGNATURE_CELL_MARGIN_TWIPS,
        right: SIGNATURE_CELL_MARGIN_TWIPS,
        top: 0,
        bottom: 0,
      };
      const size = signatureSizeInSheet(signer);
      if (signer.facsimile && size.width > 0 && size.height > 0) {
        cell.image = { data: signer.facsimile.png, width: size.width, height: size.height };
      }
      return cell;
    };
    const table = new Table({
      rows: [
        createRow([
          { label: t.object_name, size: 30, colSpan: 3, bold: true },
          { label: data.doc.objectName, size: 70, colSpan: 7, bold: true },
        ]),
        ...rows,
        createRow([
          { label: t.work_type, size: 30, colSpan: 3 },
          { label: t.full_name, size: 20, colSpan: 2 },
          { label: t.signature, size: 20, colSpan: 2 },
          { label: t.signing_date, size: 30, colSpan: 3 },
        ]),
        ...signers.map((signer) =>
          createRow(
            [
              { label: signer.role, size: 30, colSpan: 3 },
              { label: signer.name, size: 20, colSpan: 2 },
              signatureCell(signer),
              { label: signer.date, size: 30, colSpan: 3 },
            ],
            // Если в ИУЛ есть факсимиле, строки подписантов одной высоты, чтобы не «прыгали».
            hasFacsimile ? SIGNATURE_ROW_HEIGHT_TWIPS : undefined,
          ),
        ),
        createSpacingRow(),
        createRow([
          { rowSpan: 5, label: t.assurance_sheet, size: 50, colSpan: 5 },
          {
            rowSpan: 2,
            label: `${data.doc.designation} ${t.u_l}`,
            size: 30,
            colSpan: 3,
          },
          { rowSpan: 1, label: t.sheet, size: 10, colSpan: 1 },
          { rowSpan: 1, label: t.sheets, size: 10, colSpan: 1 },
        ]),
        createRow([
          { rowSpan: 1, label: '1', size: 10, colSpan: 1 },
          { rowSpan: 1, label: '1', size: 10, colSpan: 1 },
        ]),
      ],
      width: {
        size: IUL_TABLE_WIDTH,
        type: WidthType.DXA,
      },
      columnWidths: [...IUL_COLUMN_WIDTHS],
      borders: {
        top: { size: 1, style: BorderStyle.SINGLE, color: '000000' },
        bottom: { size: 1, style: BorderStyle.SINGLE, color: '000000' },
        left: { size: 1, style: BorderStyle.SINGLE, color: '000000' },
        right: { size: 1, style: BorderStyle.SINGLE, color: '000000' },
        insideHorizontal: {
          size: 1,
          style: BorderStyle.SINGLE,
          color: '000000',
        },
        insideVertical: { size: 1, style: BorderStyle.SINGLE, color: '000000' },
      },
    });

    return table;
  }

  function createSpacingRow() {
    const spans = [3, 2, 2, 3];
    return new TableRow({
      children: [
        ...spans.map((size) => {
          return new TableCell({
            children: [new Paragraph('')],
            columnSpan: size,
            verticalAlign: VerticalAlign.CENTER,
            width: {
              size: size * 10,
              type: WidthType.PERCENTAGE,
            },
          });
        }),
      ],
    });
  }

  type CellSpec = {
    label: string;
    colSpan?: number;
    rowSpan?: number;
    size: number;
    bold?: boolean;
    alignment?: keyof typeof AlignmentType;
    /** Поля ячейки, twips (только у графы «Подпись», когда есть факсимиле). */
    margins?: { left: number; right: number; top: number; bottom: number };
    /** Картинка вместо текста: PNG и размер в px при 96 dpi. */
    image?: { data: Uint8Array; width: number; height: number };
  };

  function createRow(cells: CellSpec[], minHeight?: number) {
    return new TableRow({
      ...(minHeight ? { height: { value: minHeight, rule: HeightRule.ATLEAST } } : {}),
      children: cells.map((cell) => {
        return new TableCell({
          width: {
            size: cell.size,
            type: WidthType.PERCENTAGE,
          },
          children: [
            cell.image
              ? new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 0, after: 0 },
                  children: [
                    new ImageRun({
                      type: 'png',
                      data: cell.image.data,
                      transformation: { width: cell.image.width, height: cell.image.height },
                      altText: { name: t.signature, description: t.facsimile_alt, title: t.signature },
                    }),
                  ],
                })
              : new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [
                    new TextRun({
                      text: cell.label,
                      bold: cell.bold === true,
                      size: 12 * 2,
                    }),
                  ],
                }),
          ],
          columnSpan: cell.colSpan,
          rowSpan: cell.rowSpan,
          verticalAlign: VerticalAlign.CENTER,
          ...(cell.margins ? { margins: cell.margins } : {}),
        });
      }),
    });
  }

  return Packer.toBlob(document);
}

