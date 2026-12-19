// AppSync JS resolver for the onChange subscription. Subscriptions are
// triggered by the mutations listed in `.for(...)`; this resolver just lets
// every authenticated subscriber receive them.
export function request() {
  return {};
}

export const response = (ctx) => ctx.result;
