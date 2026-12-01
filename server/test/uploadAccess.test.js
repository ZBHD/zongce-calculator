'use strict';

const { canAccessUploadScope } = require('../src/middleware/uploadAccess');

describe('protected upload scope', () => {
  test('owner and school admin can read a file', () => {
    expect(canAccessUploadScope({ id: 1, role: 'student' }, { user_id: 1 })).toBe(true);
    expect(canAccessUploadScope({ id: 9, role: 'school_admin' }, { user_id: 1, college_id: 2, class_name: 'A' })).toBe(true);
  });

  test('college and class scopes are tenant-bound', () => {
    expect(canAccessUploadScope({ id: 9, role: 'college_admin', college_id: 2 }, { user_id: 1, college_id: 2 })).toBe(true);
    expect(canAccessUploadScope({ id: 9, role: 'college_admin', college_id: 3 }, { user_id: 1, college_id: 2 })).toBe(false);
    expect(canAccessUploadScope({ id: 9, role: 'class_committee', class_name: 'A', college_id: 2 }, { user_id: 1, class_name: 'A', college_id: 2 })).toBe(true);
    expect(canAccessUploadScope({ id: 9, role: 'class_committee', class_name: 'A', college_id: 3 }, { user_id: 1, class_name: 'A', college_id: 2 })).toBe(false);
  });
});
