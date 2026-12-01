const fs = require('fs');
const path = require('path');

test('first-login password change sends the original password for verification', () => {
  const loginSource = fs.readFileSync(
    path.resolve(__dirname, '../../client/src/views/Login.vue'),
    'utf8'
  );
  expect(loginSource).toMatch(/old_password:\s*loginForm\.password/);
  expect(loginSource).not.toMatch(/\{\s*user_id:\s*pendingUserId\s*,\s*new_password:/);
  expect(loginSource).toMatch(/\.modal-box\s*\{[\s\S]*?max-width:\s*calc\(100vw\s*-\s*32px\)/);
});

test('import history details use the deployment API prefix and auth token', () => {
  for (const relativePath of [
    '../../client/src/components/BatchOperations.vue',
    '../../client/src/views/ImportHistory.vue',
  ]) {
    const source = fs.readFileSync(path.resolve(__dirname, relativePath), 'utf8');
    expect(source).not.toMatch(/axios\.get\(`\/api\/import-histories/);
    expect(source).toMatch(/ax\.get\(`\/import-histories\/\$\{history\.id\}`/);
    // Legacy instances install the bearer interceptor locally; newer screens
    // use createApiClient(), which also carries cookies and CSRF headers.
    expect(source).toMatch(/(?:config\.headers\.Authorization\s*=\s*`Bearer \$\{token\}`|createApiClient\(API\))/);
    expect(source).toMatch(/import \{ ElMessage \} from 'element-plus'/);
  }
});
