const { User, RefreshToken, Role, EmployeeDocument, sequelize } = require("../models");
const { Op } = require("sequelize");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const { ADMIN } = require("../utils/constants");
const {
  generateAccessToken,
  generateRefreshToken,
} = require("../utils/generateToken");
const {
  refresh_token_expires_days,
  refresh_jwt_secret,
} = require("../config/config");

const { validateQueryParams } = require("../utils/validateQueryParams");
const { parsePositiveInteger } = require("../utils/getPositiveInteger");
const { buildAccessPayload } = require("../utils/accessControl");

const ALLOWED_ROLES = [
    "ADMIN",
    "DESIGN HEAD",
    "INVENTORY MANAGER",
    "PROJECT MANAGER",
    "ACCOUNT MANAGER",
    "CLIENT MANAGER",
];

const MANAGED_USER_ROLES = ALLOWED_ROLES.filter((role) => role !== ADMIN);

// Include legacy users with a NULL role because NULL != 'ADMIN' is not true in SQL.
const findManagedUser = (id, options = {}) =>
  User.findOne({
    where: {
      id,
      [Op.or]: [
        { role: { [Op.is]: null } },
        { role: { [Op.ne]: ADMIN } },
      ],
    },
    ...options,
});

const formatManagedUser = (user) => {
  const data = user.toJSON();
  delete data.password;
  data.profile = data.profile
    ? `data:${data.profileContentType || "image/png"};base64,${data.profile.toString("base64")}`
    : null;
  return data;
};

// ---------- Employee registration helpers ----------

const GENDERS = ["Male", "Female", "Other"];

const MOBILE_REGEX = /^[6-9]\d{9}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const AADHAAR_REGEX = /^\d{12}$/;
const BANK_ACCOUNT_REGEX = /^\d{9,18}$/;
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const PAN_REGEX = /^[A-Z]{5}\d{4}[A-Z]$/;
const NAME_REGEX = /^[A-Za-z][A-Za-z .'-]*$/;
const PASSWORD_RULES = [
  [/^[\s\S]{8,64}$/, "Password must be 8 to 64 characters long."],
  [/[a-z]/, "Password must include a lowercase letter."],
  [/[A-Z]/, "Password must include an uppercase letter."],
  [/\d/, "Password must include a digit."],
  [/[!@#$%^&*(),.?":{}|<>]/, "Password must include a special character."],
];

const validatePassword = (password) => {
  const errors = [];
  if (typeof password !== "string" || password.length === 0) {
    return [{ field: "password", message: "Password is required." }];
  }

  PASSWORD_RULES.forEach(([rule, message]) => {
    if (!rule.test(password)) errors.push({ field: "password", message });
  });
  return errors;
};

// FormData sends everything as text, and null/undefined arrive as "null"/"undefined".
const clean = (value) => {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  return text === "" || text === "null" || text === "undefined" ? null : text;
};

const isValidDateOnly = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "");
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
};

const todayDateOnly = () => new Date().toISOString().slice(0, 10);

const readEmployeeBody = (body = {}) => ({
  // Personal Details
  name: clean(body.name),
  gender: clean(body.gender),
  dateOfBirth: clean(body.dateOfBirth),
  mobileNumber: clean(body.mobileNumber),
  email: clean(body.email)?.toLowerCase() ?? null,
  aadhaarNumber: clean(body.aadhaarNumber),
  currentAddress: clean(body.currentAddress),
  permanentAddress: clean(body.permanentAddress),
  emergencyContactName: clean(body.emergencyContactName),
  emergencyContactNumber: clean(body.emergencyContactNumber),

  // Employment Details
  dateOfJoining: clean(body.dateOfJoining),
  employeeType: clean(body.employeeType),
  department: clean(body.department),
  designation: clean(body.designation),
  workEmail: clean(body.workEmail)?.toLowerCase() ?? null,
  role: clean(body.role),
  roleId: clean(body.roleId),

  // Banking Details
  bankName: clean(body.bankName),
  accountHolderName: clean(body.accountHolderName),
  bankAccountNumber: clean(body.bankAccountNumber),
  ifscCode: clean(body.ifscCode)?.toUpperCase() ?? null,
  panNumber: clean(body.panNumber)?.toUpperCase() ?? null,
});

const validateEmployee = (data, password, { isEdit = false } = {}) => {
  const errors = [];
  const addError = (field, message) => errors.push({ field, message });

  const required = {
    name: "Name",
    gender: "Gender",
    dateOfBirth: "Date of birth",
    mobileNumber: "Mobile number",
    email: "Email address",
    aadhaarNumber: "Aadhaar number",
    currentAddress: "Current address",
    dateOfJoining: "Date of joining",
    employeeType: "Employee type",
    workEmail: "Work email",
    roleId: "Role",
  };

  Object.entries(required).forEach(([field, label]) => {
    if (!data[field]) addError(field, `${label} is required.`);
  });

  // Lengths match the users table columns
  const maxLengths = {
    name: 100,
    emergencyContactName: 100,
    employeeType: 50,
    department: 100,
    designation: 100,
    workEmail: 100,
    bankName: 100,
    accountHolderName: 100,
    currentAddress: 500,
    permanentAddress: 500,
  };

  Object.entries(maxLengths).forEach(([field, max]) => {
    if (data[field] && data[field].length > max) {
      addError(field, `${field} must be ${max} characters or fewer.`);
    }
  });

  if (data.name && (data.name.length < 2 || !NAME_REGEX.test(data.name))) {
    addError("name", "Enter a valid name.");
  }
  if (data.gender && !GENDERS.includes(data.gender)) {
    addError("gender", `Gender must be one of: ${GENDERS.join(", ")}.`);
  }
  if (data.mobileNumber && !MOBILE_REGEX.test(data.mobileNumber)) {
    addError("mobileNumber", "Enter a valid 10-digit Indian mobile number.");
  }
  if (data.emergencyContactNumber && !MOBILE_REGEX.test(data.emergencyContactNumber)) {
    addError("emergencyContactNumber", "Enter a valid 10-digit Indian mobile number.");
  }
  if (data.email && !EMAIL_REGEX.test(data.email)) {
    addError("email", "Enter a valid email address.");
  }
  if (data.workEmail && !EMAIL_REGEX.test(data.workEmail)) {
    addError("workEmail", "Enter a valid work email address.");
  }
  if (data.aadhaarNumber && !AADHAAR_REGEX.test(data.aadhaarNumber)) {
    addError("aadhaarNumber", "Aadhaar number must contain exactly 12 digits.");
  }
  if (data.bankAccountNumber && !BANK_ACCOUNT_REGEX.test(data.bankAccountNumber)) {
    addError("bankAccountNumber", "Account number must contain 9 to 18 digits.");
  }
  if (data.ifscCode && !IFSC_REGEX.test(data.ifscCode)) {
    addError("ifscCode", "Enter a valid 11-character IFSC code.");
  }
  if (data.panNumber && !PAN_REGEX.test(data.panNumber)) {
    addError("panNumber", "Enter a valid PAN number.");
  }
  if (data.roleId && !/^[1-9]\d*$/.test(data.roleId)) {
    addError("roleId", "Role ID must be a positive integer.");
  }

  const dobValid = data.dateOfBirth && isValidDateOnly(data.dateOfBirth);
  const dojValid = data.dateOfJoining && isValidDateOnly(data.dateOfJoining);

  if (data.dateOfBirth && !dobValid) {
    addError("dateOfBirth", "Date of birth must be a valid YYYY-MM-DD date.");
  } else if (dobValid && data.dateOfBirth >= todayDateOnly()) {
    addError("dateOfBirth", "Date of birth must be earlier than today.");
  }

  if (data.dateOfJoining && !dojValid) {
    addError("dateOfJoining", "Date of joining must be a valid YYYY-MM-DD date.");
  } else if (dobValid && dojValid && data.dateOfJoining <= data.dateOfBirth) {
    addError("dateOfJoining", "Date of joining must be after date of birth.");
  }

  if (!isEdit) {
    errors.push(...validatePassword(password));
  } else if (password !== undefined && password !== null && password !== "") {
    errors.push(...validatePassword(password));
  }

  return errors;
};

// Tells the frontend exactly which unique field is already used.
const findDuplicateFields = async (data, transaction, excludeUserId = null) => {
  const checks = [
    ["email", "Email address"],
    ["mobileNumber", "Mobile number"],
    ["aadhaarNumber", "Aadhaar number"],
    ["workEmail", "Work email"],
    ["panNumber", "PAN number"],
  ].filter(([field]) => data[field]);

  if (!checks.length) return [];

  const existingUsers = await User.findAll({
    where: {
      [Op.or]: checks.map(([field]) => ({ [field]: data[field] })),
      ...(excludeUserId ? { id: { [Op.ne]: excludeUserId } } : {}),
    },
    attributes: checks.map(([field]) => field),
    transaction,
  });

  return checks
    .filter(([field]) =>
      existingUsers.some(
        (user) => String(user[field]).toLowerCase() === String(data[field]).toLowerCase()
      )
    )
    .map(([field, label]) => ({ field, message: `${label} is already in use.` }));
};

// removedDocumentIds can arrive as "3", ["3", "4"] or "3,4"
const parseIdList = (value) =>
  [...new Set(
    [].concat(value ?? [])
      .flatMap((item) => String(item).split(","))
      .map((item) => Number(item.trim()))
      .filter((id) => Number.isInteger(id) && id > 0)
  )];

const httpError = (status, message, errors) =>
  Object.assign(new Error(message), { status, errors });

exports.adminRegistration = async (req, res) => {
  try {
    const {
      name,
      email,
      mobileNumber,
      gender,
      password,
    } = req.body;

    if (!name || !email || !mobileNumber  || !password) {
      return res.status(400).json({
        success: false,
        message: "All fields are required",
      });
    }

    const existingUser = await User.findOne({ where: { email } });
    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: "Admin with this email already exists",
      });
    }
    let adminRole = await Role.findOne({ where: { name: ADMIN } });
    if (!adminRole) {
      adminRole = await Role.create({ name: ADMIN });
    }

    const existingUserWithMobile = await User.findOne({ where: { mobileNumber } });
    if (existingUserWithMobile) {
      return res.status(400).json({
        success: false,
        message: "User with this mobile number already exists",
      });
    }


    let profileImage = null;
    let profileContentType = null;

    if (req.file) {
      profileImage = req.file?.buffer || null;
      profileContentType = req.file?.mimetype || null;
    }

    const hashedPassword = await bcrypt.hash(password, 10);


    await User.create({
      role: adminRole.name,
      roleId: adminRole.id,
      name,
      email,
      mobileNumber,
      gender: gender || null,
      password :hashedPassword,
      profile: profileImage,
      profileContentType,

    });

    res.status(201).json({
      success: true,
      message: "Admin Registered successfully",
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      message: "Failed to Register User",
    });
  }
};

exports.login = async (req, res) => {
  try {
    const { workEmail, email, password, roleId } = req.body || {};
    const loginIdentifier = workEmail || email;

    if (
      typeof loginIdentifier !== "string" ||
      !loginIdentifier.trim() ||
      typeof password !== "string" ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: "Work email and password are required.",
      });
    }
    const normalizedLoginIdentifier = loginIdentifier.trim().toLowerCase();

    const parsedRoleId = parsePositiveInteger(roleId, null);
    if (parsedRoleId === null) {
      return res.status(400).json({
        success: false,
        message: "Please select a valid role.",
      });
    }

    const user = await User.findOne({
      where: {
        [Op.or]: [
          { workEmail: normalizedLoginIdentifier },
          {
            email: normalizedLoginIdentifier,
            workEmail: { [Op.is]: null },
          },
        ],
        roleId: parsedRoleId,
      },
      include: [{ association: "roleDetails", attributes: ["id", "name"], required: false }],
    });

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or role.",
      });
    }

    if (!user.active) {
      return res.status(403).json({
        success: false,
        message: "Your account is inactive. Please contact administrator.",
      });
    }

    const isPasswordValid = await bcrypt.compare(
      password,
      user.password
    );

    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: "Incorrect password. Please try again.",
      });
    }

    // Role name from the roles table (old role column as a fallback)
    const roleName = user.roleDetails?.name || user.role || null;

    const payload = {
      id: user.id,
      email: user.email,
      role: roleName,
      roleId: user.roleId,
    };

    const accessToken = generateAccessToken(payload);
    const refreshToken = generateRefreshToken(payload);

    const expiresAt = new Date(
      Date.now() +
        refresh_token_expires_days * 24 * 60 * 60 * 1000
    );

    await RefreshToken.create({
      userId: user.id,
      token: refreshToken,
      expiresAt,
      isRevoked: false,
    });

    res.cookie("accessToken", accessToken, {
      httpOnly: true,
      secure: true,
      sameSite: "Strict",
      maxAge: 15 * 60 * 1000,
    });

    res.cookie("refreshToken", refreshToken, {
      httpOnly: true,
      secure: true,
      sameSite: "Strict",
      maxAge: refresh_token_expires_days * 24 * 60 * 60 * 1000,
    });


    const access = await buildAccessPayload(user);

    return res.status(200).json({
      success: true,
      message: "Login successful.",
      data: {
        isAdmin: access.isAdmin,
        modules: access.modules,
        moduleKeys: access.moduleKeys,
        id: user.id,
        name: user.name,
        email: user.email,
        workEmail: user.workEmail,
        mobileNumber: user.mobileNumber,
        gender: user.gender,
        roleId: user.roleId,
        role: roleName,

        profile: user.profile
          ? `data:${user.profileContentType};base64,${user.profile.toString("base64")}`
          : null,
      },
    });

  } catch (error) {
    console.error("Login Error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong during login.",
    });
  }
};

exports.refreshAccessToken = async (req, res) => {
  try {
    const refreshToken = req.cookies?.refreshToken;

    if (!refreshToken) {
      return res.status(401).json({
        success: false,
        message: "Refresh token not found. Please login again.",
      });
    }

    let decoded;

    try {
      decoded = jwt.verify(refreshToken, refresh_jwt_secret);
    } catch (error) {
      return res.status(401).json({
        success: false,
        message:
          error.name === "TokenExpiredError"
            ? "Refresh token expired. Please login again."
            : "Invalid refresh token. Please login again.",
      });
    }

    const storedToken = await RefreshToken.findOne({
      where: {
        token: refreshToken,
        userId: decoded.id,
        isRevoked: false,
      },
    });

    // console.log("storedToken",storedToken);
    

    if (!storedToken) {
      return res.status(401).json({
        success: false,
        message: "Refresh token is invalid or revoked. Please login again.",
      });
    }

    if (new Date(storedToken.expiresAt) <= new Date()) {
      await storedToken.update({
        isRevoked: true,
      });

      return res.status(401).json({
        success: false,
        message: "Refresh token expired. Please login again.",
      });
    }

    const user = await User.findByPk(decoded.id);

    if (!user || !user.active) {
      return res.status(403).json({
        success: false,
        message: "User account is inactive or does not exist.",
      });
    }

    const payload = {
      id: user.id,
      email: user.email,
      role: user.role,
      roleId: user.roleId,
    };

    const newAccessToken = generateAccessToken(payload);

    res.cookie("accessToken", newAccessToken, {
      httpOnly: true,
      secure: true,
      sameSite: "strict",
      maxAge: 15 * 60 * 1000,
    });

    return res.status(200).json({
      success: true,
      message: "Access token refreshed successfully.",
    });

  } catch (error) {
    console.error("Refresh Token Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to refresh access token.",
    });
  }
};

exports.employeeRegistration = async (req, res) => {
  const data = readEmployeeBody(req.body);
  const password = typeof req.body?.password === "string" ? req.body.password : "";

  const errors = validateEmployee(data, password);
  if (errors.length > 0) {
    return res.status(400).json({
      success: false,
      message: "Employee details are invalid.",
      errors,
    });
  }

  const profileFile = req.files?.profile?.[0] || null;
  const documentFiles = req.files?.documents || [];

  try {
    const employee = await sequelize.transaction(async (transaction) => {
      const role = await Role.findByPk(Number(data.roleId), { transaction });
      if (!role) {
        throw httpError(400, "Employee details are invalid.", [
          { field: "roleId", message: "Selected role does not exist." },
        ]);
      }
      if (role.name === ADMIN) {
        throw httpError(400, "Employee details are invalid.", [
          { field: "roleId", message: "The ADMIN role cannot be assigned to an employee." },
        ]);
      }

      const duplicates = await findDuplicateFields(data, transaction);
      if (duplicates.length > 0) {
        throw httpError(409, "An employee with these details already exists.", duplicates);
      }

      const hashedPassword = await bcrypt.hash(password, 10);

      const createdUser = await User.create(
        {
          ...data,
          role: role.name,
          roleId: role.id,
          password: hashedPassword,
          profile: profileFile ? profileFile.buffer : null,
          profileContentType: profileFile ? profileFile.mimetype : null,
        },
        { transaction }
      );

      if (documentFiles.length > 0) {
        await EmployeeDocument.bulkCreate(
          documentFiles.map((file) => ({
            userId: createdUser.id,
            fileName: file.originalname,
            document: file.buffer,
            documentContentType: file.mimetype,
            uploadedBy: req.user?.id ?? null,
          })),
          { transaction }
        );
      }

      return createdUser;
    });

    return res.status(201).json({
      success: true,
      message: "Employee registered successfully.",
      data: {
        id: employee.id,
        name: employee.name,
        email: employee.email,
        workEmail: employee.workEmail,
        role: employee.role,
        roleId: employee.roleId,
        documentsCount: documentFiles.length,
      },
    });
  } catch (error) {

    console.log("error",error);
    
    if (error.status) {
      return res.status(error.status).json({
        success: false,
        message: error.message,
        ...(error.errors ? { errors: error.errors } : {}),
      });
    }

    if (error.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({
        success: false,
        message: "An employee with these details already exists.",
        errors: (error.errors || []).map((item) => ({
          field: item.path,
          message: `${item.path} is already in use.`,
        })),
      });
    }

    if (error.name === "SequelizeValidationError") {
      return res.status(400).json({
        success: false,
        message: "Employee details are invalid.",
        errors: error.errors.map((item) => ({ field: item.path, message: item.message })),
      });
    }

    console.error("Employee Registration Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to register employee.",
    });
  }
};

exports.logOut = async (req, res) => {
  try {
    const userId = req.user.id;

    await RefreshToken.update(
      { isRevoked: true },
      {
        where: {
          userId,
          isRevoked: false,
        },
      }
    );

    const cookieOptions = {
      httpOnly: true,
      secure: true,
      sameSite: "strict",
      path: "/",
    };

    res.clearCookie("accessToken", cookieOptions);
    res.clearCookie("refreshToken", cookieOptions);

    return res.status(200).json({
      success: true,
      message: "Logged out successfully.",
    });
  } catch (error) {
    console.error("Logout Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to logout.",
    });
  }
};

exports.getUser = async (req, res) => {
  try {
    const userId = req.user.id;

    const user = await User.findByPk(userId, {
      attributes: {
        exclude: ["password"],
      },
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found.",
      });
    }

    const userData = user.toJSON();

    const profileImage = userData.profile
      ? `data:${
          userData.profileContentType || "image/png"
        };base64,${userData.profile.toString("base64")}`
      : null;

    userData.profile = profileImage;

    return res.status(200).json({
      success: true,
      message: "User details fetched successfully.",
      data: userData,
    });

  } catch (error) {
    console.error("Get User Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to get user details.",
    });
  }
};

exports.getAllUsers = async (req, res) => {
  try {
    const { page, limit, offset, searchTerm, isAll } = validateQueryParams(req.query);
    const { role, roleId, active, employeeType } = req.query;

    // Hide the admin. "role != ADMIN" alone would also hide new employees,
    // because their old role column is NULL and NULL != 'ADMIN' is not true in SQL.
    const conditions = [
      {
        [Op.or]: [
          { role: { [Op.is]: null } },
          { role: { [Op.ne]: ADMIN } },
        ],
      },
    ];

    if (searchTerm) {
      const like = `%${searchTerm}%`;
      conditions.push({
        [Op.or]: [
          { name: { [Op.like]: like } },
          { email: { [Op.like]: like } },
          { workEmail: { [Op.like]: like } },
          { mobileNumber: { [Op.like]: like } },
          { department: { [Op.like]: like } },
          { designation: { [Op.like]: like } },
          { "$roleDetails.name$": { [Op.like]: like } },
        ],
      });
    }

    // Filter by role id (new roles table)
    if (roleId && roleId !== "all") {
      const parsedRoleId = parsePositiveInteger(roleId, null);
      if (parsedRoleId === null) {
        return res.status(400).json({
          success: false,
          message: "Role ID must be a positive integer.",
        });
      }
      conditions.push({ roleId: parsedRoleId });
    }

    // Filter by role name (works for old users and new roles table users)
    if (role && role !== "all") {
      if (role === ADMIN) {
        return res.status(200).json({
          success: true,
          message: "Users fetched successfully.",
          data: [],
          pagination: {
            totalRecords: 0,
            totalPages: 0,
            currentPage: 1,
            itemsPerPage: 0,
            isAll,
          },
        });
      }

      conditions.push({
        [Op.or]: [{ role }, { "$roleDetails.name$": role }],
      });
    }

    if (active === "true" || active === "false") {
      conditions.push({ active: active === "true" });
    }


    if (employeeType && employeeType !== "all") {
      conditions.push({ employeeType });
    }

    const queryOptions = {
      where: { [Op.and]: conditions },
      attributes: { exclude: ["password"] },
      include: [
        {
          association: "roleDetails",
          attributes: ["id", "name"],
          required: false,
        },
      ],
      order: [["createdAt", "DESC"]],
      distinct: true,
    };

    if (!isAll) {
      queryOptions.limit = limit;
      queryOptions.offset = offset;
    }

    const { rows, count } = await User.findAndCountAll(queryOptions);

    const userData = rows.map((user) => {
      const data = user.toJSON();

      data.profile = data.profile
        ? `data:${data.profileContentType || "image/png"};base64,${data.profile.toString("base64")}`
        : null;

      // Frontend shows "role": new employees use the roles table name, old users keep their old role
      data.role = data.roleDetails?.name || data.role || null;

      return data;
    });

    return res.status(200).json({
      success: true,
      message: "Users fetched successfully.",
      data: userData,
      pagination: {
        totalRecords: count,
        totalPages: isAll ? (count > 0 ? 1 : 0) : Math.ceil(count / limit),
        currentPage: isAll ? 1 : page,
        itemsPerPage: isAll ? count : limit,
        isAll,
      },
    });
  } catch (error) {
    console.error("Get All Users Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to get users.",
    });
  }
};

exports.getUserById = async (req, res) => {
  const userId = parsePositiveInteger(req.params.id);

  if (userId === null) {
    return res.status(400).json({
      success: false,
      message: "User ID must be a positive integer.",
    });
  }

  try {
    const user = await User.findByPk(userId, {
      attributes: {
        exclude: ["password"],
      },
      include: [
        {
          association: "roleDetails",
          attributes: ["id", "name"],
          required: false,
        },
        {
          // File data is left out here; only the details are needed for the form
          association: "documents",
          attributes: ["id", "fileName", "documentContentType", "createdAt"],
          required: false,
          separate: true,
          order: [["createdAt", "ASC"]],
        },
      ],
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found.",
      });
    }

    const data = user.toJSON();

    data.profile = data.profile
      ? `data:${data.profileContentType || "image/png"};base64,${data.profile.toString("base64")}`
      : null;

    // New employees use the roles table name, old users keep their old role
    data.role = data.roleDetails?.name || data.role || null;
    data.documents = data.documents || [];

    return res.status(200).json({
      success: true,
      message: "User details fetched successfully.",
      data,
    });

  } catch (error) {
    console.error("Get User By ID Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch user details.",
    });
  }
};

exports.addEmployeeDocuments = async (req, res) => {
  const userId = parsePositiveInteger(req.params.id);
  if (userId === null) {
    return res.status(400).json({
      success: false,
      message: "Employee ID must be a positive integer.",
    });
  }

  const files = req.files || [];
  if (files.length === 0) {
    return res.status(400).json({
      success: false,
      message: "Select at least one employee document to upload.",
    });
  }

  try {
    const documents = await sequelize.transaction(async (transaction) => {
      const user = await findManagedUser(userId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!user) {
        throw httpError(404, "Employee not found.");
      }

      return EmployeeDocument.bulkCreate(
        files.map((file) => ({
          userId: user.id,
          fileName: file.originalname,
          document: file.buffer,
          documentContentType: file.mimetype,
          uploadedBy: req.user?.id ?? null,
        })),
        { transaction }
      );
    });

    return res.status(201).json({
      success: true,
      message: "Employee documents uploaded successfully.",
      data: documents.map(({ id, fileName, documentContentType, createdAt }) => ({
        id,
        fileName,
        documentContentType,
        createdAt,
      })),
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Add Employee Documents Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to upload employee documents.",
    });
  }
};

exports.getEmployeeDocumentById = async (req, res) => {
  const documentId = parsePositiveInteger(req.params.id);
  if (documentId === null) {
    return res.status(400).json({
      success: false,
      message: "Document ID must be a positive integer.",
    });
  }

  try {
    const document = await EmployeeDocument.findByPk(documentId, {
      attributes: ["id", "fileName", "document", "documentContentType", "createdAt"],
    });
    if (!document) {
      return res.status(404).json({
        success: false,
        message: "Employee document not found.",
      });
    }

    const data = document.toJSON();
    data.document = Buffer.from(data.document).toString("base64");

    return res.status(200).json({
      success: true,
      message: "Employee document fetched successfully.",
      data,
    });
  } catch (error) {
    console.error("Get Employee Document Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch employee document.",
    });
  }
};

exports.deleteEmployeeDocument = async (req, res) => {
  const documentId = parsePositiveInteger(req.params.id);
  if (documentId === null) {
    return res.status(400).json({
      success: false,
      message: "Document ID must be a positive integer.",
    });
  }

  try {
    const deletedDocumentId = await sequelize.transaction(async (transaction) => {
      const document = await EmployeeDocument.findByPk(documentId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!document) {
        return null;
      }

      await document.destroy({ transaction });
      return document.id;
    });

    if (deletedDocumentId === null) {
      return res.status(404).json({
        success: false,
        message: "Employee document not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Employee document deleted successfully.",
      data: { id: deletedDocumentId },
    });
  } catch (error) {
    console.error("Delete Employee Document Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to delete employee document.",
    });
  }
};

exports.editUser = async (req, res) => {
  const userId = parsePositiveInteger(req.params.id);
  if (userId === null) {
    return res.status(400).json({
      success: false,
      message: "User ID must be a positive integer.",
    });
  }

  const data = readEmployeeBody(req.body);
  const password = req.body?.password;
  const errors = validateEmployee(data, password, { isEdit: true });

  if (errors.length > 0) {
    return res.status(400).json({
      success: false,
      message: "Employee details are invalid.",
      errors,
    });
  }

  const profileFile = req.files?.profile?.[0] || null;
  const newDocuments = req.files?.documents || [];
  const removedDocumentIds = parseIdList(req.body?.removedDocumentIds);

  try {
    await sequelize.transaction(async (transaction) => {
      const user = await findManagedUser(userId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!user) {
        throw httpError(404, "Employee not found.");
      }

      const role = await Role.findByPk(Number(data.roleId), { transaction });
      if (!role) {
        throw httpError(400, "Employee details are invalid.", [
          { field: "roleId", message: "Selected role does not exist." },
        ]);
      }
      if (role.name === ADMIN) {
        throw httpError(400, "Employee details are invalid.", [
          { field: "roleId", message: "The ADMIN role cannot be assigned to an employee." },
        ]);
      }

      const duplicates = await findDuplicateFields(data, transaction, user.id);
      if (duplicates.length > 0) {
        throw httpError(409, "An employee with these details already exists.", duplicates);
      }

      // Only remove documents that belong to this employee.
      const existingDocuments = await EmployeeDocument.findAll({
        where: { userId: user.id },
        attributes: ["id"],
        transaction,
      });
      const existingIds = existingDocuments.map((document) => document.id);
      const unknownIds = removedDocumentIds.filter((id) => !existingIds.includes(id));

      if (unknownIds.length > 0) {
        throw httpError(400, "Employee details are invalid.", [
          {
            field: "removedDocumentIds",
            message: `Documents not found for this employee: ${unknownIds.join(", ")}`,
          },
        ]);
      }

      const updateData = { ...data };
      delete updateData.role;
      if (typeof password === "string" && password.length > 0) {
        updateData.password = await bcrypt.hash(password, 10);
      }

      await user.update(
        {
          ...updateData,
          role: role.name,
          roleId: role.id,
          ...(profileFile
            ? { profile: profileFile.buffer, profileContentType: profileFile.mimetype }
            : {}),
        },
        { transaction }
      );

      if (updateData.password) {
        await RefreshToken.update(
          { isRevoked: true },
          { where: { userId: user.id, isRevoked: false }, transaction }
        );
      }

      if (removedDocumentIds.length > 0) {
        await EmployeeDocument.destroy({
          where: { userId: user.id, id: removedDocumentIds },
          transaction,
        });
      }

      if (newDocuments.length > 0) {
        await EmployeeDocument.bulkCreate(
          newDocuments.map((file) => ({
            userId: user.id,
            fileName: file.originalname,
            document: file.buffer,
            documentContentType: file.mimetype,
            uploadedBy: req.user?.id ?? null,
          })),
          { transaction }
        );
      }
    });

    // Return the same shape as getUserById
    const updatedUser = await User.findByPk(userId, {
      attributes: { exclude: ["password"] },
      include: [
        { association: "roleDetails", attributes: ["id", "name"], required: false },
        {
          association: "documents",
          attributes: ["id", "fileName", "documentContentType", "createdAt"],
          required: false,
          separate: true,
          order: [["createdAt", "ASC"]],
        },
      ],
    });

    const responseData = formatManagedUser(updatedUser);
    responseData.role = responseData.roleDetails?.name || responseData.role || null;
    responseData.documents = responseData.documents || [];

    return res.status(200).json({
      success: true,
      message: "Employee updated successfully.",
      data: responseData,
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({
        success: false,
        message: error.message,
        ...(error.errors ? { errors: error.errors } : {}),
      });
    }

    if (error.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({
        success: false,
        message: "An employee with these details already exists.",
        errors: (error.errors || []).map((item) => ({
          field: item.path,
          message: `${item.path} is already in use.`,
        })),
      });
    }

    if (error.name === "SequelizeValidationError") {
      return res.status(400).json({
        success: false,
        message: "Employee details are invalid.",
        errors: error.errors.map((item) => ({ field: item.path, message: item.message })),
      });
    }

    console.error("Edit User Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update employee.",
    });
  }
};

exports.changeUserActiveStatus = async (req, res) => {
  const userId = parsePositiveInteger(req.params.id);

  if (userId === null) {
    return res.status(400).json({
      success: false,
      message: "User ID must be a positive integer.",
    });
  }

  try {
    const user = await sequelize.transaction(async (transaction) => {
      const managedUser = await findManagedUser(userId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!managedUser) {
        return null;
      }

      managedUser.active = !managedUser.active;

      await managedUser.save({ transaction });

      if (!managedUser.active) {
        await RefreshToken.update(
          { isRevoked: true },
          {
            where: {
              userId,
              isRevoked: false,
            },
            transaction,
          }
        );
      }

      return managedUser;
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Employee not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "User active status updated successfully.",
      data: {
        id: user.id,
        active: user.active,
      },
    });

  } catch (error) {
    console.error("Change User Active Status Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to change user active status.",
    });
  }
};

exports.deleteUser = async (req, res) => {
  const userId = parsePositiveInteger(req.params.id);
  if (userId === null) {
    return res.status(400).json({
      success: false,
      message: "User ID must be a positive integer.",
    });
  }

  try {
    const deletedUserId = await sequelize.transaction(async (transaction) => {
      const user = await findManagedUser(userId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!user) {
        return null;
      }

      await RefreshToken.destroy({
        where: { userId },
        transaction,
      });
      await user.destroy({ transaction });
      return user.id;
    });

    if (deletedUserId === null) {
      return res.status(404).json({
        success: false,
        message: "Employee not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "User deleted successfully.",
      data: { id: deletedUserId },
    });
  } catch (error) {
    console.error("Delete User Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to delete user.",
    });
  }
};

exports.changeUserPassword = async (req, res) => {
  const userId = parsePositiveInteger(req.params.id);
  if (userId === null) {
    return res.status(400).json({
      success: false,
      message: "User ID must be a positive integer.",
    });
  }

  const password = req.body?.newPassword ?? req.body?.password;
  const errors = validatePassword(password);
  if (errors.length > 0) {
    return res.status(400).json({
      success: false,
      message: "Password is invalid.",
      errors,
    });
  }

  try {
    const hashedPassword = await bcrypt.hash(password, 10);
    const updatedUserId = await sequelize.transaction(async (transaction) => {
      const user = await findManagedUser(userId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!user) {
        return null;
      }

      user.password = hashedPassword;
      await user.save({ transaction });
      await RefreshToken.update(
        { isRevoked: true },
        { where: { userId: user.id, isRevoked: false }, transaction }
      );

      return user.id;
    });

    if (updatedUserId === null) {
      return res.status(404).json({
        success: false,
        message: "Employee not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Employee password reset successfully.",
    });
  } catch (error) {
    console.error("Change User Password Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to change user password.",
    });
  }
};