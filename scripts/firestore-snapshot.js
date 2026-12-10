// Leitura paginada em um único readTime, incluindo subcoleções sem documento pai.
export async function collectFirestoreSnapshot(api, { projectId = 'marcaflow-inpi', readTime = new Date(Date.now() - 5000).toISOString(), maxDocuments = 50000 } = {}) {
  if (projectId !== 'marcaflow-inpi') throw new Error('Projeto inesperado para este exportador.');
  const root = `projects/${projectId}/databases/(default)/documents`;
  const documents = [], visited = new Set();
  async function visit(parent, depth = 0) {
    if (depth > 50 || visited.has(parent)) throw new Error('Hierarquia de documentos inválida.');
    visited.add(parent);
    let collectionPage;
    do {
      const collections = await api.post(`/v1/${parent}:listCollectionIds`, { pageSize: 100, readTime, ...(collectionPage ? { pageToken: collectionPage } : {}) }, { skipLog: { body: true, resBody: true } });
      for (const collection of collections.body.collectionIds || []) {
        if (!collection || collection.includes('/')) throw new Error('Coleção inválida.');
        let pageToken;
        do {
          const result = await api.get(`/v1/${parent}/${encodeURIComponent(collection)}`, { queryParams: { pageSize: 100, showMissing: true, readTime, ...(pageToken ? { pageToken } : {}) }, skipLog: { resBody: true } });
          for (const document of result.body.documents || []) {
            if (!document.name?.startsWith(root + '/')) throw new Error('Documento fora do projeto.');
            if (document.createTime || document.fields) {
              documents.push(document);
              if (documents.length > maxDocuments) throw new Error('Limite de documentos excedido; snapshot não foi concluído.');
            }
            await visit(document.name, depth + 1);
          }
          pageToken = result.body.nextPageToken;
        } while (pageToken);
      }
      collectionPage = collections.body.nextPageToken;
    } while (collectionPage);
  }
  await visit(root);
  return { format: 'marcaflow-firestore-snapshot', version: 1, projectId, readTime, capturedAt: new Date().toISOString(), documents };
}
