export function formatMoney(amount: number) {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function roundMoney(amount: number) {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

export function sumMoney(items: Array<{ amount: number }>) {
  return roundMoney(items.reduce((total, item) => total + item.amount, 0));
}
