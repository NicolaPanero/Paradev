import { z } from "zod";
import { ACP_HARNESSES } from "../../../chat-v3/acpCatalogue";
import { resolveForkAcpCli } from "../../../chat-v3/forkAcpLaunch";
import {
	type ForkModelCatalog,
	getForkModelCatalog,
} from "../../../chat-v3/forkModelCatalog";
import { protectedProcedure } from "../../index";

export const forkModelCatalogProcedures = {
	modelCatalog: protectedProcedure
		.input(
			z.object({
				agent: z.string().min(1),
				accountSelection: z.string().nullable().optional(),
				workspaceId: z.string().uuid().optional(),
				projectId: z.string().uuid().optional(),
				model: z.string().optional(),
				refresh: z.boolean().optional(),
			}),
		)
		.query(
			async ({ ctx, input }): Promise<ForkModelCatalog> => ({
				...(await getForkModelCatalog(
					ctx.db,
					input,
					undefined,
					undefined,
					async (options, projectId) => {
						const entry = ACP_HARNESSES[options.harness];
						return entry
							? (await resolveForkAcpCli(ctx.db, entry, options, projectId))
									.version
							: undefined;
					},
				)),
				supportsCursorContext: true,
			}),
		),
};
