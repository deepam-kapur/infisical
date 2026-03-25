import { WebResourceListItemSchema } from "./web-resource-schemas";

export const getWebResourceListItem = () => {
  return {
    name: WebResourceListItemSchema.shape.name.value,
    resource: WebResourceListItemSchema.shape.resource.value
  };
};
