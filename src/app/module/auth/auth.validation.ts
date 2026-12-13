import z from "zod";

export const PatientRegisterZodSchema = z.object({
	name: z.string().min(2, "Name must be at least 3 characters").max(50, "Name can be maximum 50 characters"),
	email: z
  		.string()
  		.trim()
  		.toLowerCase()
  		.email("Invalid email format"),
	password: 
		z.string()
		.min(8, "Password must be at least 8 characters long")
		.max(64, "Password must not exceed 64 characters")
		.regex(/[A-Z]/, "Password must contain at least one uppercase letter")
		.regex(/[a-z]/, "Password must contain at least one lowercase letter")
		.regex(/[0-9]/, "Password must contain at least one number")
		.regex(/[^A-Za-z0-9]/, "Password must contain at least one special character")
		.refine((val) => !/\s/.test(val), "Password cannot contain spaces"),
	patient: z.object({
		contactNumber: 
			z.string()
			.trim()
    		.regex(/^\+?[1-9]\d{6,14}$/,"Enter a valid phone number (e.g., +8801712345678 or 01712345678)")
			.optional(),
		address: 
			z.string()
    		.trim()
    		.min(2, "Address must be at least 5 characters")
    		.max(255, "Address cannot exceed 255 characters")
    		.optional()
	}).optional()
})

export const PatientEmailVerifyZodSchema = z.object({
	email: z
  		.string()
  		.trim()
  		.toLowerCase()
  		.email("Invalid email format"),
	otp: z.string().length(6)
})

export const PatientLoginZodSchema = z.object({
	email: z
  		.string()
  		.trim()
  		.toLowerCase()
  		.email("Invalid email format"),
	password: 
		z.string()
		.min(8, "Password must be at least 8 characters long")
		.max(64, "Password must not exceed 64 characters")
		.regex(/[A-Z]/, "Password must contain at least one uppercase letter")
		.regex(/[a-z]/, "Password must contain at least one lowercase letter")
		.regex(/[0-9]/, "Password must contain at least one number")
		.regex(/[^A-Za-z0-9]/, "Password must contain at least one special character")
		.refine((val) => !/\s/.test(val), "Password cannot contain spaces")
})

export const ForgotPasswordZodSchema = z.object({
	email: z
  		.string()
  		.trim()
  		.toLowerCase()
  		.email("Invalid email format")
})

export const ResetPasswordZodSchema = z.object({
	email: z
  		.string()
  		.trim()
  		.toLowerCase()
  		.email("Invalid email format"),
	newPassword: 
		z.string()
		.min(8, "Password must be at least 8 characters long")
		.max(64, "Password must not exceed 64 characters")
		.regex(/[A-Z]/, "Password must contain at least one uppercase letter")
		.regex(/[a-z]/, "Password must contain at least one lowercase letter")
		.regex(/[0-9]/, "Password must contain at least one number")
		.regex(/[^A-Za-z0-9]/, "Password must contain at least one special character")
		.refine((val) => !/\s/.test(val), "Password cannot contain spaces"),
	confirmPassword: 
		z.string()
		.min(8, "Password must be at least 8 characters long")
		.max(64, "Password must not exceed 64 characters")
		.regex(/[A-Z]/, "Password must contain at least one uppercase letter")
		.regex(/[a-z]/, "Password must contain at least one lowercase letter")
		.regex(/[0-9]/, "Password must contain at least one number")
		.regex(/[^A-Za-z0-9]/, "Password must contain at least one special character")
		.refine((val) => !/\s/.test(val), "Password cannot contain spaces"),
	otp: z.string().length(6)
})