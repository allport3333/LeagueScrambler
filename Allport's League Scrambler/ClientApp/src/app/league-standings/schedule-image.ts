export interface ScheduleCourtCard {
    label: string;
    pairs: { id: number; name: string }[];
}

export interface ScheduleImageWeek {
    date: string;
    heading: string;
    groups: { slot: string; time: string; courts: ScheduleCourtCard[] }[];
}

export async function renderScheduleImage(title: string, weeks: ScheduleImageWeek[]) {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas is unavailable.');

    const padding = 22, gap = 12, line = 22;
    const groups = weeks.flatMap(week => week.groups);
    const courts = groups.flatMap(group => group.courts);
    const columns = Math.min(4, Math.max(1, ...groups.map(group => group.courts.length)));
    context.font = '16px Arial';
    const cardWidth = Math.max(178, ...courts.flatMap(court => [court.label, ...court.pairs.map(pair => pair.name)])
        .map(label => Math.ceil(context.measureText(label).width) + 30));
    context.font = 'bold 26px Arial';
    const width = Math.max(Math.ceil(context.measureText(title).width), columns * cardWidth + (columns - 1) * gap, 340) + padding * 2;
    const rowHeight = (items: ScheduleCourtCard[]) => 40 + line * Math.max(1, ...items.map(court => court.pairs.length));
    const rows = (items: ScheduleCourtCard[]) => Array.from({ length: Math.ceil(items.length / columns) },
        (_, index) => items.slice(index * columns, (index + 1) * columns));
    const height = 83 + padding + weeks.reduce((total, week) => total + 44 +
        (week.groups.length ? week.groups.reduce((sum, group) =>
            sum + 30 + rows(group.courts).reduce((size, row) => size + rowHeight(row) + gap, 0), 0) : 26), 0);
    const scale = Math.min(2, 16000 / width, 16000 / height, Math.sqrt(60_000_000 / (width * height)));
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    context.scale(scale, scale);
    context.textBaseline = 'middle';
    context.fillStyle = '#f1f5f9';
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#192e48';
    context.fillRect(0, 0, width, 72);
    context.fillStyle = '#fff';
    context.textAlign = 'center';
    context.font = 'bold 26px Arial';
    context.fillText(title, width / 2, 26);
    context.font = '15px Arial';
    context.fillText('Rotating Pairs Schedule · Eastern Time', width / 2, 52);
    context.textAlign = 'left';
    let y = 83;
    for (const week of weeks) {
        context.fillStyle = '#192e48';
        context.font = 'bold 17px Arial';
        context.fillText(week.heading, padding, y + 15, width - padding * 2);
        y += 34;
        if (!week.groups.length) {
            context.font = '16px Arial';
            context.fillText('No courts scheduled', padding, y + 11);
            y += 26;
        }
        for (const group of week.groups) {
            context.fillStyle = '#294766';
            context.font = 'bold 19px Arial';
            context.fillText(group.time, padding, y + 13);
            y += 30;
            for (const row of rows(group.courts)) {
                const cardHeight = rowHeight(row);
                row.forEach((court, index) => {
                    const x = padding + index * (cardWidth + gap);
                    context.fillStyle = '#fff';
                    context.fillRect(x, y, cardWidth, cardHeight);
                    context.strokeStyle = '#c4d2df';
                    context.strokeRect(x, y, cardWidth, cardHeight);
                    context.fillStyle = '#192e48';
                    context.font = 'bold 16px Arial';
                    context.fillText(court.label, x + 13, y + 19);
                    context.font = '16px Arial';
                    court.pairs.forEach((pair, position) => context.fillText(pair.name, x + 13, y + 44 + line * position));
                });
                y += cardHeight + gap;
            }
        }
        y += 10;
    }
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(result =>
        result ? resolve(result) : reject(new Error('PNG encoding failed.')), 'image/png'));
    canvas.width = canvas.height = 0;
    return { blob, width };
}
