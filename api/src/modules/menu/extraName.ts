/** "Extra chicken (Large)": the name a person reads for an extra together with the price option picked. Plain extras (one price, no label) are just their name. */
export const extraDisplayName = (name: string, optionLabel: string | null | undefined) => (optionLabel ? `${name} (${optionLabel})` : name);
