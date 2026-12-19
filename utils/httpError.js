const httpError = (statusCode, message, extra = {}) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.status = statusCode;
  Object.assign(error, extra);
  return error;
};

const sendServiceError = (res, error, logLabel, fallbackMessage) => {
  const status = error.statusCode || error.status;
  if (status && status < 500) {
    const payload = {
      success: false,
      message: error.message,
    };
    if (error.errors) payload.errors = error.errors;
    if (error.code) payload.code = error.code;
    return res.status(status).json(payload);
  }

  if (error.name === "SequelizeUniqueConstraintError") {
    return res.status(409).json({
      success: false,
      message: error.errors?.[0]?.message || "Duplicate record already exists.",
    });
  }

  if (error.name === "SequelizeForeignKeyConstraintError") {
    return res.status(409).json({
      success: false,
      message: "Record cannot be modified or deleted because it is referenced elsewhere.",
    });
  }

  if (error.name === "SequelizeValidationError") {
    return res.status(400).json({
      success: false,
      message: "Validation failed.",
      errors: error.errors.map((e) => e.message),
    });
  }

  console.error(`${logLabel} Error:`, error);
  return res.status(500).json({
    success: false,
    message: fallbackMessage,
  });
};

module.exports = {
  httpError,
  sendServiceError,
};
