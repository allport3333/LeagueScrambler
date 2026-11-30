export interface StandingsImageCell {
    text: string;
    substitute?: boolean;
    emphasized?: boolean;
    dropped?: boolean;
}

export interface StandingsImageData {
    title: string;
    subtitle: string;
    columns: string[];
    rows: StandingsImageCell[][];
    adjustment?: string;
    highlightColumn?: number;
    rankedItemLabel?: string;
    groups?: {start: number; label: string; background: string; foreground: string}[];
}

const fontSize = 14;
const regular = fontSize + 'px Arial, sans-serif';
const bold = 'bold ' + regular;
const padding = 16;
const gap = 14;
const rowHeight = 25;
const headerY = 89;

export function measureStandingsImage(data: StandingsImageData) {
    const context = document.createElement('canvas').getContext('2d');
    if (!context) throw new Error('Canvas is unavailable.');
    context.font = bold;
    const widths = data.columns.map((label, column) => {
        let width = context.measureText(label).width;
        for (const row of data.rows) width = Math.max(width, context.measureText(row[column].text).width);
        return Math.ceil(width) + (column === 1 ? 24 : 14);
    });
    const groups = data.groups ?? [];
    const groupWidth = Math.max(0, ...groups.map(group => Math.ceil(context.measureText(group.label).width) + 24));
    const columnsWidth = widths.reduce((sum, width) => sum + width, 0);
    const panelWidth = Math.max(groupWidth, columnsWidth);
    widths[1] += panelWidth - columnsWidth;
    context.font = 'bold 28px Arial, sans-serif';
    const titleWidth = Math.ceil(context.measureText(data.title).width);
    context.font = regular;
    const subtitleWidth = Math.ceil(context.measureText(data.subtitle).width);
    const hasSubstitute = data.rows.some(row => row.some(cell => cell.substitute));
    const hasAdjustment = data.rows.some(row => row.some(cell => cell.emphasized));
    const hasDropped = data.rows.some(row => row.some(cell => cell.dropped));
    const legend = [
        hasSubstitute ? 'Shaded: substitute score' : '',
        hasAdjustment ? data.adjustment + ': adjusted substitute score' : '',
        hasDropped ? 'Bold red: dropped score' : ''
    ].filter(Boolean).join('  |  ');
    const textWidth = Math.max(titleWidth, subtitleWidth, Math.ceil(context.measureText(legend).width));
    return {widths, panelWidth, legend, textWidth, rows: data.rows.length, groups};
}

type StandingsImageMetrics = ReturnType<typeof measureStandingsImage>;

function getPanelRange(rows: number, panels: number, index: number) {
    const size = Math.floor(rows / panels);
    const remainder = rows % panels;
    const start = index * size + Math.min(index, remainder);
    return {start, end: start + size + (index < remainder ? 1 : 0)};
}

export function fitStandingsImage(metrics: StandingsImageMetrics, availableWidth: number, availableHeight: number, readableSize = false) {
    const dimensions = (panelCount: number) => {
        let panelRows = Math.ceil(metrics.rows / panelCount);
        if (metrics.groups.length) {
            panelRows = 0;
            for (let panel = 0; panel < panelCount; panel++) {
                const {start, end} = getPanelRange(metrics.rows, panelCount, panel);
                const internalGroups = metrics.groups.filter(group => group.start > start && group.start < end).length;
                panelRows = Math.max(panelRows, end - start + internalGroups + 1);
            }
        }
        const gridWidth = metrics.panelWidth * panelCount + gap * (panelCount - 1);
        const width = Math.max(gridWidth, metrics.textWidth) + padding * 2;
        const gridBottom = headerY + (panelRows + 1) * rowHeight;
        const height = gridBottom + padding + (metrics.legend ? 25 : 0);
        return {panelCount, gridWidth, gridBottom, width, height,
            scale: Math.min(availableWidth / width, availableHeight / height)};
    };
    const single = dimensions(1);
    const comfortableScale = 11 / fontSize;
    if (readableSize || single.scale >= comfortableScale) return single;

    const candidates = [single];
    let bestScale = single.scale;
    for (let sections = 2; sections <= metrics.rows; sections++) {
        const candidate = dimensions(sections);
        // The width only grows as sections are added.
        if (availableWidth / candidate.width < bestScale) break;
        candidates.push(candidate);
        bestScale = Math.max(bestScale, candidate.scale);
    }

    // Keep the standings continuous when splitting gives only a small improvement.
    const meaningfulScale = Math.min(comfortableScale, bestScale / 1.15);
    return candidates.find(candidate => candidate.scale >= meaningfulScale) ?? single;
}

type StandingsImageLayout = ReturnType<typeof fitStandingsImage>;

export async function renderStandingsImage(data: StandingsImageData, metrics: StandingsImageMetrics,
    layout: StandingsImageLayout): Promise<Blob> {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas is unavailable.');
    const {width, height, gridWidth, gridBottom, panelCount} = layout;
    const {widths, panelWidth, legend} = metrics;
    const scale = Math.max(1, 3000 / width);
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    context.scale(scale, scale);
    context.textBaseline = 'middle';
    context.fillStyle = '#f1f5f9';
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#192e48';
    context.fillRect(0, 0, width, 74);
    context.textAlign = 'center';
    context.fillStyle = '#ffffff';
    context.font = 'bold 28px Arial, sans-serif';
    context.fillText(data.title, width / 2, data.subtitle ? 30 : 37);
    context.font = regular;
    context.fillStyle = '#dce7f4';
    context.fillText(data.subtitle, width / 2, 56);

    const drawRow = (cells: StandingsImageCell[], x: number, y: number, row: number): void => {
        cells.forEach((cell, column) => {
            const cellWidth = widths[column];
            const header = row === -1;
            context.fillStyle = header ? '#294766' : cell.substitute ? '#eadcf2' : column === data.highlightColumn ? '#e2efe5' :
                column === 0 && data.highlightColumn != null ? '#e1ebf6' : row % 2 === 0 ? '#ffffff' : '#f5f8fc';
            context.fillRect(x, y, cellWidth, rowHeight);
            context.strokeStyle = header ? '#58718c' : '#ccd8e4';
            context.strokeRect(x, y, cellWidth, rowHeight);
            context.font = header || cell.dropped || column === 2 ? bold : regular;
            context.fillStyle = header ? '#ffffff' : cell.emphasized || cell.dropped ? '#8a253a' : '#192e48';
            context.textAlign = column === 1 ? 'left' : 'center';
            context.fillText(cell.text, column === 1 ? x + 10 : x + cellWidth / 2, y + rowHeight / 2);
            x += cellWidth;
        });
    };
    let groupIndex = -1;
    for (let panel = 0; panel < panelCount; panel++) {
        const x = (width - gridWidth) / 2 + panel * (panelWidth + gap);
        drawRow(data.columns.map(text => ({text})), x, headerY, -1);
        const {start, end} = getPanelRange(data.rows.length, panelCount, panel);
        let y = headerY + rowHeight;
        for (let index = start; index < end; index++) {
            const startsGroup = metrics.groups[groupIndex + 1]?.start === index;
            if (startsGroup) groupIndex++;
            const group = metrics.groups[groupIndex];
            if (group && (index === start || startsGroup)) {
                context.fillStyle = group.background;
                context.fillRect(x, y, panelWidth, rowHeight);
                context.strokeStyle = '#ccd8e4';
                context.strokeRect(x, y, panelWidth, rowHeight);
                context.fillStyle = group.foreground;
                context.font = bold;
                context.textAlign = 'left';
                context.fillText(group.label, x + 10, y + rowHeight / 2);
                y += rowHeight;
            }
            drawRow(data.rows[index], x, y, index - start);
            y += rowHeight;
        }
    }
    if (legend) {
        context.font = regular;
        context.fillStyle = '#334861';
        context.textAlign = 'center';
        context.fillText(legend, width / 2, gridBottom + 20);
    }

    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(result => {
        if (result) resolve(result);
        else reject(new Error('PNG encoding failed.'));
    }, 'image/png'));
    canvas.width = canvas.height = 0;
    return blob;
}
