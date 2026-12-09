import { normalizeMilestone, parseCreateMilestoneBody } from '#server/utils/milestone-utils';
import { executeGitHubRequest, extractRepoParams } from '#server/utils/repo-route-utils';

export default defineEventHandler(async (event) => {
  const { owner, repo } = extractRepoParams(event);
  const body = parseCreateMilestoneBody(await readBody(event).catch(() => null));

  return executeGitHubRequest(
    event,
    async (octokit) => {
      const { data } = await octokit.request('POST /repos/{owner}/{repo}/milestones', {
        owner,
        repo,
        title: body.title,
        ...(body.due_on ? { due_on: body.due_on } : {}),
        ...(body.description !== undefined && body.description !== null
          ? { description: body.description }
          : {}),
        ...(body.state ? { state: body.state } : {}),
      });

      return normalizeMilestone(data);
    },
    'Failed to create milestone'
  );
});
