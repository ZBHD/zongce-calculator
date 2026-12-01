const { authorizeReportRequest } = require('../src/routes/report');

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test('allows scoped manager roles to reach report controller', () => {
  for (const role of ['class_committee', 'counselor', 'college_admin', 'school_admin']) {
    const req = { user: { id: 10, role }, params: { userId: '20' } };
    const res = response();
    const next = jest.fn();

    authorizeReportRequest(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(200);
  }
});

test('allows a student to request their own report only', () => {
  const ownReq = { user: { id: 10, role: 'student' }, params: { userId: '10' } };
  const ownRes = response();
  const ownNext = jest.fn();
  authorizeReportRequest(ownReq, ownRes, ownNext);
  expect(ownNext).toHaveBeenCalledTimes(1);

  const otherReq = { user: { id: 10, role: 'student' }, params: { userId: '20' } };
  const otherRes = response();
  const otherNext = jest.fn();
  authorizeReportRequest(otherReq, otherRes, otherNext);
  expect(otherNext).not.toHaveBeenCalled();
  expect(otherRes.statusCode).toBe(403);
});
