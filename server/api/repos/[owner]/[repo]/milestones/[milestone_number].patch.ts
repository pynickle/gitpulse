import { normalizeMilestone, parseUpdateMilestoneBody } from '#server/utils/milestone-utils';
import { executeGitHubRequest, extractMilestoneRouteParams } from '#server/utils/repo-route-utils';

export default defineEventHandler(async (event) => {
  const { owner, repo, milestoneNumber } = extractMilestoneRouteParams(event);
  const body = parseUpdateMilestoneBody(await readBody(event).catch(() => null));

  return executeGitHubRequest(
    event,
    async (octokit) => {
      // GitHub's REST API clears due_on when `due_on: null` is sent, though
      // Octokit's OpenAPI type narrows `due_on` to `string | undefined`.
      const parameters = {
        owner,
        repo,
        milestone_number: milestoneNumber,
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.description !== undefined ? { description: body.description ?? '' } : {}),
        ...(body.due_on !== undefined ? { due_on: body.due_on as string | undefined } : {}),
        ...(body.state !== undefined ? { state: body.state } : {}),
      };

      const { data } = await octokit.request(
        'PATCH /repos/{owner}/{repo}/milestones/{milestone_number}',
        parameters
      );

      return normalizeMilestone(data);
    },
    'Failed to update milestone'
  );
});
