interface CompactableRepoFileTreeNode {
  name: string;
  path: string;
  type: 'directory' | 'file';
  children: readonly CompactableRepoFileTreeNode[];
}

export interface RepoFileTreeRow<T> {
  node: T;
  depth: number;
  label: string;
  collapsePath: string;
}

export function isSingleChildDirectoryChain(node: {
  type: string;
  children: readonly { type: string }[];
}): boolean {
  return (
    node.type === 'directory' &&
    node.children.length === 1 &&
    node.children[0]?.type === 'directory'
  );
}

export function compactRepoFileTreeRows<
  T extends CompactableRepoFileTreeNode & { children: readonly T[] },
>(nodes: readonly T[], isCollapsed: (path: string) => boolean): RepoFileTreeRow<T>[] {
  const rows: RepoFileTreeRow<T>[] = [];

  const visit = (level: readonly T[], depth: number) => {
    for (const node of level) {
      let visibleNode = node;
      const labelParts = [node.name];

      while (isSingleChildDirectoryChain(visibleNode)) {
        const child = visibleNode.children[0];
        if (!child) break;
        visibleNode = child;
        labelParts.push(visibleNode.name);
      }

      const collapsePath = visibleNode.path;
      rows.push({ node: visibleNode, depth, label: labelParts.join('/'), collapsePath });

      if (visibleNode.type === 'directory' && !isCollapsed(collapsePath)) {
        visit(visibleNode.children, depth + 1);
      }
    }
  };

  visit(nodes, 0);
  return rows;
}
