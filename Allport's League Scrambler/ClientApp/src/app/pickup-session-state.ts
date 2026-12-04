export function pickupState(state: number, recurring = false): string {
    if (state === 1 && recurring) return 'Open';
    return ['Draft', 'Published', 'In Progress', 'Completed', 'Cancelled'][state] ?? '';
}

export function pickupSessionAction(state: number): string {
    return state === 1 ? 'Manage Session' : state === 2 ? 'Continue Session' : 'View Session';
}
