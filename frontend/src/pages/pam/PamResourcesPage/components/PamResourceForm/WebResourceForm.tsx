import { Controller, FormProvider, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";

import { Button, Checkbox, FormControl, Input, ModalClose, Select, SelectItem } from "@app/components/v2";
import { gatewaysQueryKeys } from "@app/hooks/api";
import { PamResourceType, TWebResource } from "@app/hooks/api/pam";
import { slugSchema } from "@app/lib/schemas";

import { MetadataFields } from "./MetadataFields";

const connectionDetailsSchema = z.object({
  host: z.string().trim().min(1, "Host is required"),
  port: z.coerce.number().int().min(1).max(65535),
  protocol: z.enum(["http", "https"]),
  tlsSkipVerify: z.boolean().default(false)
});

// Web resources don't require a gateway — Playwright connects directly to the target.
// gatewayId is optional: omit for internally-accessible apps, or set for apps behind a gateway.
const formSchema = z.object({
  name: slugSchema({ min: 1, max: 64, field: "Name" }),
  gatewayId: z.string().optional(),
  metadata: z
    .object({ key: z.string().trim().min(1), value: z.string().trim().default("") })
    .array()
    .optional(),
  resourceType: z.literal(PamResourceType.Web),
  connectionDetails: connectionDetailsSchema
});

type FormData = z.infer<typeof formSchema>;

type Props = {
  resource?: TWebResource;
  onSubmit: (formData: FormData) => Promise<void>;
};

export const WebResourceForm = ({ resource, onSubmit }: Props) => {
  const isUpdate = Boolean(resource);
  const { data: gateways, isPending: isGatewaysLoading } = useQuery(gatewaysQueryKeys.list());

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: resource
      ? {
          ...(resource as unknown as FormData),
          resourceType: PamResourceType.Web
        }
      : {
          resourceType: PamResourceType.Web,
          connectionDetails: {
            host: "",
            port: 80,
            protocol: "http",
            tlsSkipVerify: false
          }
        }
  });

  const {
    control,
    handleSubmit,
    formState: { isSubmitting, isDirty }
  } = form;

  return (
    <FormProvider {...form}>
      <form onSubmit={handleSubmit(onSubmit)}>
        <Controller
          name="name"
          control={control}
          render={({ field, fieldState: { error } }) => (
            <FormControl
              helperText="Name must be slug-friendly"
              errorText={error?.message}
              isError={Boolean(error?.message)}
              label="Name"
            >
              <Input autoFocus placeholder="my-web-app" {...field} />
            </FormControl>
          )}
        />
        <Controller
          control={control}
          name="gatewayId"
          render={({ field: { value, onChange }, fieldState: { error } }) => (
            <FormControl
              isError={Boolean(error?.message)}
              errorText={error?.message}
              label="Gateway"
              helperText="Optional — leave blank to connect directly (for internally-accessible web apps)"
            >
              <Select
                value={value || (null as unknown as string)}
                onValueChange={onChange}
                className="w-full border border-mineshaft-500"
                dropdownContainerClassName="max-w-none"
                isLoading={isGatewaysLoading}
                placeholder="No gateway (direct connection)"
                position="popper"
              >
                {(gateways || []).map((el) => (
                  <SelectItem value={el.id} key={el.id}>
                    {el.name}
                  </SelectItem>
                ))}
              </Select>
            </FormControl>
          )}
        />
        <div className="mb-4 rounded-sm border border-mineshaft-600 bg-mineshaft-700/70 p-3 pb-0">
          <div className="mt-[0.675rem] flex items-start gap-2">
            <Controller
              name="connectionDetails.protocol"
              control={control}
              render={({ field, fieldState: { error } }) => (
                <FormControl
                  className="w-28"
                  errorText={error?.message}
                  isError={Boolean(error?.message)}
                  label="Protocol"
                >
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectItem value="http">http</SelectItem>
                    <SelectItem value="https">https</SelectItem>
                  </Select>
                </FormControl>
              )}
            />
            <Controller
              name="connectionDetails.host"
              control={control}
              render={({ field, fieldState: { error } }) => (
                <FormControl
                  className="flex-1"
                  errorText={error?.message}
                  isError={Boolean(error?.message)}
                  label="Host"
                >
                  <Input placeholder="192.168.1.10 or jenkins.internal" {...field} />
                </FormControl>
              )}
            />
            <Controller
              name="connectionDetails.port"
              control={control}
              render={({ field, fieldState: { error } }) => (
                <FormControl
                  className="w-28"
                  errorText={error?.message}
                  isError={Boolean(error?.message)}
                  label="Port"
                >
                  <Input type="number" {...field} />
                </FormControl>
              )}
            />
          </div>
          <Controller
            name="connectionDetails.tlsSkipVerify"
            control={control}
            render={({ field }) => (
              <Checkbox
                id="tlsSkipVerify"
                isChecked={field.value}
                onCheckedChange={field.onChange}
                className="mb-3"
              >
                Skip TLS certificate verification
                <span className="ml-1 text-xs text-yellow-500">(use only for internal resources with self-signed certs)</span>
              </Checkbox>
            )}
          />
        </div>
        <MetadataFields />
        <div className="mt-6 flex items-center">
          <Button
            className="mr-4"
            size="sm"
            type="submit"
            colorSchema="secondary"
            isLoading={isSubmitting}
            isDisabled={isSubmitting || !isDirty}
          >
            {isUpdate ? "Update Details" : "Create Resource"}
          </Button>
          <ModalClose asChild>
            <Button colorSchema="secondary" variant="plain">
              Cancel
            </Button>
          </ModalClose>
        </div>
      </form>
    </FormProvider>
  );
};
