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
    adjustment: string;
}

export async function renderStandingsImage(data: StandingsImageData): Promise<{blob: Blob; width: number}> {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas is unavailable.');
    const regular = '14px Arial, sans-serif';
    const bold = 'bold 14px Arial, sans-serif';
    const padding = 16;
    const gap = 14;
    const rowHeight = 25;
    const headerY = 89;
    const panelCount = data.rows.length > 1 ? 2 : 1;
    const panelRows = Math.ceil(data.rows.length / panelCount);
    context.font = bold;
    const widths = data.columns.map((label, column) => {
        let width = context.measureText(label).width;
        for (const row of data.rows) width = Math.max(width, context.measureText(row[column].text).width);
        return Math.ceil(width) + (column === 1 ? 24 : 14);
    });
    const panelWidth = widths.reduce((sum, width) => sum + width, 0);
    const gridWidth = panelWidth * panelCount + gap * (panelCount - 1);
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
    const width = Math.max(gridWidth, titleWidth, subtitleWidth, Math.ceil(context.measureText(legend).width)) + padding * 2;
    const gridBottom = headerY + (panelRows + 1) * rowHeight;
    const height = gridBottom + padding + (legend ? 25 : 0);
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
    context.fillText(data.title, width / 2, 30);
    context.font = regular;
    context.fillStyle = '#dce7f4';
    context.fillText(data.subtitle, width / 2, 56);

    const drawRow = (cells: StandingsImageCell[], x: number, y: number, row: number): void => {
        cells.forEach((cell, column) => {
            const cellWidth = widths[column];
            const header = row === -1;
            context.fillStyle = header ? '#294766' : cell.substitute ? '#eadcf2' : column === 2 ? '#e2efe5' :
                column === 0 ? '#e1ebf6' : row % 2 === 0 ? '#ffffff' : '#f5f8fc';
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
    for (let panel = 0; panel < panelCount; panel++) {
        const x = (width - gridWidth) / 2 + panel * (panelWidth + gap);
        drawRow(data.columns.map(text => ({text})), x, headerY, -1);
        data.rows.slice(panel * panelRows, (panel + 1) * panelRows).forEach((cells, index) =>
            drawRow(cells, x, headerY + (index + 1) * rowHeight, index));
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
    const imageWidth = canvas.width;
    canvas.width = canvas.height = 0;
    return {blob, width: imageWidth};
}
