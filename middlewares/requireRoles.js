const normalizeRole = (userOrRole) => {
  const raw =
    typeof userOrRole === 'string'
      ? userOrRole
      : userOrRole?.roleDetails?.name || userOrRole?.role || '';
  return String(raw).trim().replace(/[\s_]+/g, '_').toUpperCase();
};

const requireRoles = (...allowed) => {
  const allowedSet = new Set(
    allowed
      .flat()
      .map((r) => String(r || '').trim().replace(/[\s_]+/g, '_').toUpperCase())
      .filter(Boolean)
  );

  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Unauthorized. Please login again.',
      });
    }

    const roleKey = normalizeRole(req.user);
    if (!allowedSet.has(roleKey)) {
      return res.status(403).json({
        success: false,
        message: 'You do not have permission to perform this action.',
      });
    }

    req.normalizedRole = roleKey;
    return next();
  };
};

module.exports = {
  normalizeRole,
  normalizeRoleName: normalizeRole,
  requireRoles,
};
